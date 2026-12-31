// What an id looks like when Actual makes it (`v4()`, throughout
// @actual-app/api 26.12.0), and when this server does. An id may still be
// other text: an importer can give its own.
//
// Our own queries take any (query-filter.ts). What Actual does with an id it is
// given isn't ours, and some of it puts the id in SQL as it is. These say which
// ids that is safe for; changes.ts has where it is asked.

import { ActualError } from "./errors.js";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function isUuid(id: string): boolean {
  return UUID.test(id);
}

/** What Actual takes as it is written, whatever it is put in. */
export function isPlain(id: string): boolean {
  return /^[\w-]+$/.test(id);
}

/**
 * Throws unless Actual can change the transactions with these ids. Its change
 * finds the rows with each id in the SQL as it is (`getTransactionsByIds`, and
 * `idsWithChildren` for a delete, which deletes every row it finds): one with a
 * quote in it could take other rows with it, up to all there are.
 */
export function checkChangeable(ids: readonly string[]): void {
  if (ids.some((id) => /['\0]/.test(id))) {
    throw new ActualError("actual-error", {
      reason: "Actual can't change a transaction whose id has a quote in it.",
    });
  }
}

/**
 * Throws unless Actual finds this very schedule or category when it changes it
 * or works it out: it asks for it in its own query language, where one that
 * isn't plain can be another, or all.
 */
export function checkFindable(kind: "schedule" | "category", id: string): void {
  if (!isPlain(id)) {
    throw new ActualError("actual-error", {
      reason: `Actual can't tell that ${kind} from others by its id, which isn't one that Actual makes. The person changes it in Actual. Nothing was changed.`,
    });
  }
}
