// People with an account here, as the page sees them: what an account says of
// its person now, and whether an admin stopped them. Both, and whether they are
// an admin, are asked at each request, so that it is over at once when it is
// taken away, whatever was under way.

import type { Account, Accounts } from "../passkeys/accounts.js";
import type { People } from "./people.js";
import type { Visitor } from "./rule.js";

export interface AccountHolders {
  visitorOf(account: Account): Visitor;
  /** The same person as they are now; null once stopped, or removed. */
  asNow(visitor: Visitor, personId: string): Visitor | null;
  isDisabled(personId: string): boolean;
  /** Admins whom nobody stopped. */
  admins(): readonly Account[];
}

export function accountHolders(deps: {
  readonly accounts: Pick<Accounts, "byId" | "all">;
  readonly people: Pick<People, "byId">;
}): AccountHolders {
  const { accounts, people } = deps;
  const isDisabled = (id: string) => people.byId(id)?.disabled === true;
  const visitorOf = (account: Account): Visitor => {
    const { issuer, claim, identity, name, isAdmin } = account;
    return {
      who: { issuer, claim, identity },
      label: name,
      // Whoever has an account was let in by an admin.
      mayEnroll: true,
      isAdmin,
    };
  };
  return {
    visitorOf,
    asNow(_visitor, personId) {
      const account = accounts.byId(personId);
      return account === null || isDisabled(personId)
        ? null
        : visitorOf(account);
    },
    isDisabled,
    admins: () =>
      accounts
        .all()
        .filter(({ isAdmin, personId }) => isAdmin && !isDisabled(personId)),
  };
}
