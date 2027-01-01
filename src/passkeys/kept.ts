// All that is kept of people who sign in with a passkey, over the enrollment
// database.

import type { Database } from "../storage/database.js";
import {
  type Accounts,
  type AccountsDeps,
  createAccounts,
} from "./accounts.js";
import { type Codes, createCodes } from "./codes.js";
import { createLinks, type Links } from "./links.js";

export interface KeptPasskeys {
  readonly database: Database;
  readonly accounts: Accounts;
  readonly codes: Codes;
  readonly links: Links;
  /** The ids of the sealing keys that its rows have. */
  keyIds(): readonly string[];
  /**
   * Seals with the current key whatever another one sealed, all or nothing;
   * how many rows weren't whole, and were left as they were.
   */
  resealAll(): number;
}

export function openKeptPasskeys(deps: AccountsDeps): KeptPasskeys {
  const accounts = createAccounts(deps);
  const codes = createCodes(deps);
  const links = createLinks(deps);
  const all = [accounts, codes, links];
  return {
    database: deps.database,
    accounts,
    codes,
    links,
    keyIds: () => [...new Set(all.flatMap((one) => one.keyIds()))],
    resealAll: () =>
      deps.database.transaction(() =>
        all.reduce((broken, one) => broken + one.resealAll(), 0),
      ),
  };
}
