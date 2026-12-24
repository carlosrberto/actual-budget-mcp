// What someone types in their AI client to connect, for the page to show
// (decisions 0027 and 0031): a list from a file, as text, with no meaning to
// this server, grouped by AI client if the file says so. A value is in the
// list, or in a file of its own that the list names, so that the list can
// hold no secret. One value may be a client's secret, so an error says the
// place in the list, and never what is there; nor a file's path, which may
// say more about the host than whoever reads the error needs (as with the
// principals file).

import { resolve } from "node:path";

export interface Detail<Value = string> {
  readonly label: string;
  readonly value: Value;
  /** Shown only when asked for. */
  readonly secret: boolean;
  /** Something to read, such as what to do in the client, not to copy. */
  readonly note: boolean;
}

/** One AI client's details, or everyone's when the file names no client. */
export interface ClientDetails<Value = string> {
  readonly client: string | null;
  readonly details: readonly Detail<Value>[];
}

/** In the file's order: one group per client, or one with no client. */
export type Details<Value = string> = readonly ClientDetails<Value>[];

/** A value as the list gives it: itself, or the path of the file it is in. */
export type ValueAt = { readonly text: string } | { readonly file: string };

/** Follows the variable's name. */
export class DetailsError extends Error {
  override readonly name = "DetailsError";
}

const FIELDS = new Set([
  "label",
  "value",
  "valueFile",
  "secret",
  "note",
  "client",
]);

const MAX_LENGTH = 2000;

const isText = (value: unknown): value is string =>
  typeof value === "string" &&
  value.trim() !== "" &&
  value.length <= MAX_LENGTH;

interface Entry extends Detail<ValueAt> {
  readonly client: string | null;
}

/**
 * The list, with each `valueFile` still a path: relative to `baseDir`, the
 * list's own folder, as in the principals file.
 */
export function detailsFrom(text: string, baseDir: string): Details<ValueAt> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Not JSON.parse's message: it quotes the text around the error.
    throw new DetailsError("It is not valid JSON.");
  }
  if (!Array.isArray(parsed)) {
    throw new DetailsError(
      'It must be a JSON list of { "label", "value" or "valueFile", "secret"?, "note"?, "client"? }.',
    );
  }
  return grouped(
    parsed.map((entry, index) => entryFrom(entry, index, baseDir)),
  );
}

const placeOf = (index: number) => `Its entry ${index + 1}`;

function entryFrom(entry: unknown, index: number, baseDir: string): Entry {
  const at = placeOf(index);
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
    throw new DetailsError(`${at} is not an object.`);
  }
  if (Object.keys(entry).some((key) => !FIELDS.has(key))) {
    throw new DetailsError(
      `${at} has a field besides "label", "value", "valueFile", "secret", "note" and "client".`,
    );
  }
  const {
    label,
    value,
    valueFile,
    secret = false,
    note = false,
    client = null,
  } = entry as Record<string, unknown>;
  if (!isText(label)) {
    throw new DetailsError(
      `${at} must have a "label", as text of at most ${MAX_LENGTH} characters.`,
    );
  }
  if ((value === undefined) === (valueFile === undefined)) {
    throw new DetailsError(
      `${at} must have either a "value" or a "valueFile", the path of a file with the value, and not both.`,
    );
  }
  if (value !== undefined && !isText(value)) {
    throw new DetailsError(
      `${at} must have its "value" as text of at most ${MAX_LENGTH} characters.`,
    );
  }
  if (valueFile !== undefined && !isText(valueFile)) {
    throw new DetailsError(`${at} must have its "valueFile" as a path.`);
  }
  if (typeof secret !== "boolean" || typeof note !== "boolean") {
    throw new DetailsError(
      `${at} must have "secret" and "note" as true or false, without quotes.`,
    );
  }
  if (secret && note) {
    throw new DetailsError(
      `${at} can't be both a "note" and a "secret": a note is always shown, a secret only when asked for.`,
    );
  }
  if (client !== null && !isText(client)) {
    throw new DetailsError(
      `${at} must have "client" as text of at most ${MAX_LENGTH} characters, or no "client".`,
    );
  }
  const given: ValueAt =
    typeof value === "string"
      ? { text: value }
      : { file: resolve(baseDir, String(valueFile)) };
  return { label, value: given, secret, note, client };
}

/**
 * Either every entry names its client or none does, so that no detail is
 * outside a client's group; and a client's entries are together, so that
 * each client is shown once.
 */
function grouped(entries: readonly Entry[]): Details<ValueAt> {
  const first = entries[0];
  const groups: { client: string | null; details: Detail<ValueAt>[] }[] = [];
  entries.forEach(({ client, ...detail }, index) => {
    const at = placeOf(index);
    if (first !== undefined && (client === null) !== (first.client === null)) {
      throw new DetailsError(
        client === null
          ? `${at} has no "client", and entry 1 has one: either every entry names its client, or none does.`
          : `${at} has a "client", and entry 1 doesn't: either every entry names its client, or none does.`,
      );
    }
    const last = groups.at(-1);
    if (last !== undefined && last.client === client) {
      last.details.push(detail);
      return;
    }
    if (groups.some((group) => group.client === client)) {
      throw new DetailsError(
        `${at} names a client that came before, with another client between them: keep each client's entries together.`,
      );
    }
    groups.push({ client, details: [detail] });
  });
  return groups;
}

/**
 * Each value that is in a file of its own, read once by `readText`, which
 * throws when it can't. One final line break is taken away, as a file made
 * by an editor or by `echo` ends with one; the rest must be a value as the
 * list's own are.
 */
export function valuesRead(
  details: Details<ValueAt>,
  readText: (path: string) => string,
): Details {
  let index = 0;
  return details.map(({ client, details: inGroup }) => ({
    client,
    details: inGroup.map(({ value, ...detail }) => {
      const at = placeOf(index++);
      if ("text" in value) return { ...detail, value: value.text };
      return { ...detail, value: fileValue(value.file, at, readText) };
    }),
  }));
}

function fileValue(
  path: string,
  at: string,
  readText: (path: string) => string,
): string {
  let text: string;
  try {
    text = readText(path);
  } catch {
    // Not the reader's message: it names the path.
    throw new DetailsError(
      `${at} has a "valueFile" that could not be read: check the path (a relative one is from this file's folder), and that this server's user can read it.`,
    );
  }
  const value = text.replace(/\r?\n$/, "");
  if (!isText(value)) {
    throw new DetailsError(
      `${at} has a "valueFile" that must hold the value, as text of at most ${MAX_LENGTH} characters.`,
    );
  }
  return value;
}
