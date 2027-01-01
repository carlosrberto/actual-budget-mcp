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
import {
  createLinks,
  type Links,
  linkKeyIds,
  linksTable,
  removeUnknownFirst,
} from "./links.js";
import {
  createProviderLinks,
  type ProviderLinks,
  providerLinkTables,
} from "./provider-links.js";

/** The rows alone, whoever they are of and whatever address they are for. */
export interface PasskeyRows {
  /**
   * The ids of the sealing keys that its rows have, but for a first admin's
   * link: see `linkKeyIds`.
   */
  keyIds(): readonly string[];
  /** Removes such a link that no key of now sealed; how many. */
  removeUnknownFirst(): number;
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
  readonly providerLinks: ProviderLinks;
}

/** What a start does with them where nobody signs in with a passkey, too. */
export function openPasskeyRows(
  deps: Pick<AccountsDeps, "database" | "sealer">,
): PasskeyRows {
  const { accounts, passkeys } = accountTables(deps);
  const codes = codesTable(deps);
  const links = linksTable(deps);
  const atProvider = providerLinkTables(deps);
  const plain = [
    accounts,
    passkeys,
    codes,
    atProvider.links,
    atProvider.admissions,
  ];
  return {
    keyIds: () => [
      ...new Set([
        ...plain.flatMap((one) => one.keyIds()),
        ...linkKeyIds(links),
      ]),
    ],
    removeUnknownFirst: () => removeUnknownFirst(links, deps.sealer.knows),
    resealAll: () =>
      deps.database.transaction(() =>
        [...plain, links].reduce((broken, one) => broken + one.resealAll(), 0),
      ),
  };
}

export const openKeptPasskeys = (deps: AccountsDeps): KeptPasskeys => ({
  ...openPasskeyRows(deps),
  database: deps.database,
  accounts: createAccounts(deps),
  codes: createCodes(deps),
  links: createLinks(deps),
  providerLinks: createProviderLinks(deps),
});
