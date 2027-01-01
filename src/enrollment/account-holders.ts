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
import type { PeopleList } from "../principals/directory.js";
import { isInFile } from "./in-file.js";
import { type People, personId, type Who } from "./people.js";
import type { Visitor } from "./visitor.js";

export interface AccountHolders {
  /** `cameAs`: as the provider said of them, when they signed in there. */
  visitorOf(account: Account, cameAs?: Visitor["cameAs"]): Visitor;
  /** The same person as they are now; null once stopped, or removed. */
  asNow(visitor: Visitor, personId: string): Visitor | null;
  isDisabled(personId: string): boolean;
  /**
   * Whether the principals file alone says what someone has: they are there and
   * have no passkey. They are a guest then, though they had an account before.
   */
  isByFile(who: Who): boolean;
  /** Admins whom nobody stopped. */
  admins(): readonly Account[];
}

export function accountHolders(deps: {
  readonly accounts: Pick<
    Accounts,
    "byId" | "all" | "isTaken" | "hasAnyPasskey"
  >;
  readonly people: Pick<People, "byId">;
  /** Who people are at the provider; null where they sign in at none. */
  readonly providerLinks: Pick<ProviderLinks, "by" | "isAllowed"> | null;
  /** The people of the principals file; null where it has none. */
  readonly file: Pick<PeopleList, "find"> | null;
}): AccountHolders {
  const { accounts, people, providerLinks } = deps;
  const isDisabled = (id: string) => people.byId(id)?.disabled === true;

  const isByFile = (who: Who) =>
    isInFile(deps.file, who) && !accounts.hasAnyPasskey(personId(who));

  /**
   * Whether their group makes them an admin: in a session that began at the
   * provider, while that is still linked to them, and while the provider hasn't
   * said otherwise since, in another session.
   */
  const isAdminThere = (
    personId: string,
    cameAs: Visitor["cameAs"],
  ): boolean => {
    if (cameAs?.isAdmin !== true) return false;
    const link = providerLinks?.by(cameAs.who) ?? null;
    return (
      link !== null &&
      link !== "broken" &&
      link.personId === personId &&
      link.isAdminThere
    );
  };

  const visitorOf: AccountHolders["visitorOf"] = (account, cameAs) => {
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
      isAdmin: account.isAdmin || isAdminThere(personId, cameAs),
      ...(mayEnroll || cameAs !== undefined ? {} : { isOfBefore: true }),
      ...(cameAs === undefined ? {} : { cameAs }),
    };
  };

  /** Still nobody's account, here or by a link; or still the file's. */
  const guestAsNow = (visitor: Visitor, personId: string) => {
    if (isDisabled(personId)) return null;
    const link = providerLinks?.by(visitor.who) ?? null;
    const isNobodys = isByFile(visitor.who)
      ? link === null || (link !== "broken" && link.personId === personId)
      : link === null && !accounts.isTaken(personId);
    return isNobodys ? visitor : null;
  };

  return {
    visitorOf,
    asNow(visitor, personId) {
      if (visitor.isGuest) return guestAsNow(visitor, personId);
      const account = accounts.byId(personId);
      return account === null || isDisabled(personId) || isByFile(account)
        ? null
        : visitorOf(account, visitor.cameAs);
    },
    isDisabled,
    isByFile,
    admins: () =>
      accounts
        .all()
        .filter(({ isAdmin, personId }) => isAdmin && !isDisabled(personId)),
  };
}
