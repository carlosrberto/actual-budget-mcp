// People with an account here, as the page sees them: what an account says of
// its person now, and whether an admin stopped them. Both, and whether they are
// an admin, are asked at each request, so that it is over at once when it is
// taken away, whatever was under way.

import {
  type Account,
  type Accounts,
  LOCAL_ISSUER,
} from "../passkeys/accounts.js";
import type { ProviderLinks } from "../passkeys/provider-links.js";
import type { People } from "./people.js";
import type { Visitor } from "./rule.js";

export interface AccountHolders {
  /** `atProvider`: as the provider said of them, when they signed in there. */
  visitorOf(account: Account, atProvider?: Visitor["atProvider"]): Visitor;
  /** The same person as they are now; null once stopped, or removed. */
  asNow(visitor: Visitor, personId: string): Visitor | null;
  isDisabled(personId: string): boolean;
  /** Admins whom nobody stopped. */
  admins(): readonly Account[];
}

export function accountHolders(deps: {
  readonly accounts: Pick<Accounts, "byId" | "all" | "isTaken">;
  readonly people: Pick<People, "byId">;
  /** Who people are at the provider; null where they sign in at none. */
  readonly providerLinks: Pick<ProviderLinks, "by" | "isAllowed"> | null;
}): AccountHolders {
  const { accounts, people, providerLinks } = deps;
  const isDisabled = (id: string) => people.byId(id)?.disabled === true;

  /**
   * Whether their group makes them an admin: in a session that began at the
   * provider, and while that is still linked to them.
   */
  const isAdminThere = (
    personId: string,
    atProvider: Visitor["atProvider"],
  ): boolean => {
    if (atProvider?.isAdmin !== true) return false;
    const link = providerLinks?.by(atProvider.who) ?? null;
    return link !== null && link !== "broken" && link.personId === personId;
  };

  const visitorOf: AccountHolders["visitorOf"] = (account, atProvider) => {
    const { issuer, claim, identity, name, personId } = account;
    // Whoever was invited was let in by an admin, and the others by the
    // provider's rule: its last word holds for their passkey too.
    const mayEnroll =
      issuer === LOCAL_ISSUER ||
      providerLinks === null ||
      providerLinks.isAllowed(personId);
    return {
      who: { issuer, claim, identity },
      label: name,
      mayEnroll,
      isAdmin: account.isAdmin || isAdminThere(personId, atProvider),
      ...(mayEnroll || atProvider !== undefined ? {} : { isOfBefore: true }),
      ...(atProvider === undefined ? {} : { atProvider }),
    };
  };

  /** Still nobody's account, here or by a link. */
  const guestAsNow = (visitor: Visitor, personId: string) =>
    accounts.isTaken(personId) ||
    (providerLinks?.by(visitor.who) ?? null) !== null ||
    isDisabled(personId)
      ? null
      : visitor;

  return {
    visitorOf,
    asNow(visitor, personId) {
      if (visitor.isGuest) return guestAsNow(visitor, personId);
      const account = accounts.byId(personId);
      return account === null || isDisabled(personId)
        ? null
        : visitorOf(account, visitor.atProvider);
    },
    isDisabled,
    admins: () =>
      accounts
        .all()
        .filter(({ isAdmin, personId }) => isAdmin && !isDisabled(personId)),
  };
}
