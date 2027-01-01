// All that is kept of people who sign in with a passkey, over the enrollment
// database.

import type { Database } from "../storage/database.js";
import {
  type Accounts,
  type AccountsDeps,
  accountTables,
  createAccounts,
} from "./accounts.js";
import { type Codes, codesTable, createCodes } from "./codes.js";
import { createLinks, type Links, linksTable } from "./links.js";

/** The rows alone, whoever they are of and whatever address they are for. */
export interface PasskeyRows {
  /** The ids of the sealing keys that its rows have. */
  keyIds(): readonly string[];
  /**
   * Seals with the current key whatever another one sealed, all or nothing;
   * how many rows weren't whole, and were left as they were.
   */
  resealAll(): number;
}

export interface KeptPasskeys extends PasskeyRows {
  readonly database: Database;
  readonly accounts: Accounts;
  readonly codes: Codes;
  readonly links: Links;
}

/** What a start does with them where nobody signs in with a passkey, too. */
export function openPasskeyRows(
  deps: Pick<AccountsDeps, "database" | "sealer">,
): PasskeyRows {
  const { accounts, passkeys } = accountTables(deps);
  const all = [accounts, passkeys, codesTable(deps), linksTable(deps)];
  return {
    keyIds: () => [...new Set(all.flatMap((one) => one.keyIds()))],
    resealAll: () =>
      deps.database.transaction(() =>
        all.reduce((broken, one) => broken + one.resealAll(), 0),
      ),
  };
}

export const openKeptPasskeys = (deps: AccountsDeps): KeptPasskeys => ({
  ...openPasskeyRows(deps),
  database: deps.database,
  accounts: createAccounts(deps),
  codes: createCodes(deps),
  links: createLinks(deps),
});
