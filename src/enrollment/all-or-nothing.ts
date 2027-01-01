// A transaction that a refusal undoes: what it wrote before is taken back, and
// whoever asked gets the reason.

import type { Database } from "../storage/database.js";
import type { RefusalCode } from "./refusals.js";

/** Why nothing was kept: thrown to leave the transaction. */
export class NotKept extends Error {
  override readonly name = "NotKept";
  constructor(readonly code: RefusalCode) {
    super(code);
  }
}

export function allOrNothing<T extends object>(
  database: Database,
  work: () => T,
): T | RefusalCode {
  try {
    return database.transaction(work);
  } catch (thrown) {
    if (thrown instanceof NotKept) return thrown.code;
    throw thrown;
  }
}
