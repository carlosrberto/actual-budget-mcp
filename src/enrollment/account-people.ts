// What an admin does to people with an account here: the account and what they
// enrolled change together, in one transaction. Someone without a budget is an
// account alone; stopping them adds the row that says so (people.ts).
//
// An admin with a passkey stays, always: without one nobody could let anyone in
// from the page.

import type { Account } from "../passkeys/accounts.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import type { AccountHolders } from "./account-holders.js";
import type { EnrolledPerson, People } from "./people.js";

export interface AccountPerson {
  readonly account: Account;
  /** What they enrolled; null for nothing, unless an admin stopped them. */
  readonly row: EnrolledPerson | null;
  readonly hasPasskey: boolean;
}

export type AccountChanged = "ok" | "no-such-person" | "last-admin";

export interface AccountPeople {
  /** Those who came first before. */
  all(): readonly AccountPerson[];
  byId(id: string): AccountPerson | null;
  disable(id: string): AccountChanged;
  enable(id: string): AccountChanged;
  remove(id: string): AccountChanged;
  setAdmin(id: string, isAdmin: boolean): AccountChanged;
}

export function accountPeople(deps: {
  readonly kept: Pick<KeptPasskeys, "accounts" | "links" | "database">;
  readonly people: Pick<
    People,
    "byId" | "stop" | "disable" | "enable" | "remove"
  >;
  readonly holders: Pick<AccountHolders, "admins">;
}): AccountPeople {
  const { people, holders } = deps;
  const { accounts, links, database } = deps.kept;

  const hasPasskey = (id: string) => accounts.passkeysOf(id).length > 0;
  const withRow = (account: Account): AccountPerson => ({
    account,
    row: people.byId(account.personId),
    hasPasskey: hasPasskey(account.personId),
  });

  const change = (
    id: string,
    how: (account: Account) => void,
  ): AccountChanged =>
    database.transaction(() => {
      const account = accounts.byId(id);
      if (account === null) return "no-such-person";
      how(account);
      return "ok";
    });

  /** The same, for what may leave them no admin. */
  const changeAdmin = (
    id: string,
    how: (account: Account) => void,
  ): AccountChanged =>
    database.transaction(() => {
      const isLast =
        accounts.byId(id)?.isAdmin === true &&
        !holders
          .admins()
          .some(({ personId }) => personId !== id && hasPasskey(personId));
      if (isLast) return "last-admin";
      return change(id, (account) => {
        how(account);
        // Whoever made them has no say in who comes in any more.
        links.cancelMadeBy(id);
      });
    });

  return {
    all: () => accounts.all().map(withRow),
    byId(id) {
      const account = accounts.byId(id);
      return account === null ? null : withRow(account);
    },
    disable: (id) =>
      changeAdmin(id, (account) => {
        if (people.byId(id) === null) people.stop(account, account.name);
        else people.disable(id);
      }),
    enable: (id) => change(id, () => people.enable(id)),
    remove: (id) =>
      changeAdmin(id, () => {
        people.remove(id);
        accounts.remove(id);
      }),
    setAdmin: (id, isAdmin) =>
      isAdmin
        ? change(id, () => accounts.setAdmin(id, true))
        : changeAdmin(id, () => accounts.setAdmin(id, false)),
  };
}
