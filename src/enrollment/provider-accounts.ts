// Which account a sign-in at the provider opens, where people sign in there and
// with a passkey (decision 0055); and linking the two, and taking a link away.
//
// A person never changes: someone the provider's rule lets in is who they are
// there, and their account has that very identity. Someone invited has one of
// this server's own, and the link is all that says who they are at the
// provider. So no link moves a budget or an app.
//
// Being signed in one way and then proving the other is what links them, never
// a name or an email address. Everything is asked again in the transaction that
// writes it, as another window may have changed it since.

import type { Connections } from "../connections/connections.js";
import { type Account, LOCAL_ISSUER } from "../passkeys/accounts.js";
import type { KeptPasskeys } from "../passkeys/kept.js";
import type { Provider, ProviderLink } from "../passkeys/provider-links.js";
import type { PeopleList } from "../principals/directory.js";
import type { AccountHolders } from "./account-holders.js";
import { type People, personId, type Who } from "./people.js";
import type { RulesVisitor } from "./rule.js";
import type { Visitor } from "./visitor.js";

/** Someone as the provider just said who they are. */
export interface ProviderPerson {
  readonly visitor: RulesVisitor;
  /** What it calls them, such as their email address. */
  readonly label: string;
}

export type NotArrived =
  | "person-disabled"
  | "account-unlinked"
  | "linked-and-in-the-file"
  | "link-damaged";

/** Why two accounts aren't linked. The last three are of the other's own. */
export type NotLinked =
  | "already-linked"
  | "link-in-the-file"
  | "link-of-another"
  | "link-disabled"
  | "link-has-budgets"
  | "link-has-apps"
  | "link-in-use";

export type NotUnlinked = "not-linked" | "last-way-in";

export interface ProviderAccounts {
  /** Who they are here, once signed in; what the provider said is kept. */
  arrive(they: ProviderPerson): Visitor | NotArrived;
  linkOf(personId: string): ProviderLink | null;
  /** Who someone signed in has to be at the provider, to show it is them. */
  identityOf(visitor: Visitor, personId: string): Who | null;
  whyNotToLink(personId: string, they: ProviderPerson): NotLinked | null;
  /** `replaced`: the account with nothing in it that gave way, if one did. */
  link(
    personId: string,
    they: ProviderPerson,
  ): { readonly replaced: string | null } | NotLinked;
  unlink(personId: string): "ok" | NotUnlinked;
}

export interface ProviderAccountsDeps {
  readonly kept: Pick<
    KeptPasskeys,
    "accounts" | "links" | "providerLinks" | "database"
  >;
  readonly people: Pick<People, "byId">;
  /** The people of the principals file. */
  readonly file: Pick<PeopleList, "find">;
  readonly connections: Pick<Connections, "listOf"> | null;
  readonly holders: Pick<AccountHolders, "visitorOf" | "isDisabled">;
  readonly provider: Provider;
}

export function createProviderAccounts(
  deps: ProviderAccountsDeps,
): ProviderAccounts {
  const { people, holders, provider } = deps;
  const { accounts, links, providerLinks, database } = deps.kept;

  const isInFile = ({ issuer, claim, identity }: Who) =>
    deps.file.find({ issuer, claim, value: identity }).kind !== "none";

  /** Someone with no account: in the file, or whom the rule doesn't allow. */
  const guest = ({ visitor }: ProviderPerson): Visitor | NotArrived => {
    const id = personId(visitor.who);
    if (holders.isDisabled(id)) return "person-disabled";
    // Links that an admin made end with their role.
    if (!visitor.isAdmin) links.cancelMadeBy(id);
    return { ...visitor, isGuest: true };
  };

  const added = ({ visitor, label }: ProviderPerson): Account => {
    const account = accounts.addOf(visitor.who, visitor.label || label);
    providerLinks.add({
      ...visitor.who,
      personId: account.personId,
      label,
      isAdminThere: visitor.isAdmin,
    });
    return account;
  };

  /** Writes what the provider said of someone with an account, who comes in. */
  const heard = (
    account: Account,
    { visitor, label }: ProviderPerson,
  ): Visitor => {
    const { who, isAdmin } = visitor;
    const { personId: id } = account;
    providerLinks.hear(who, { label, isAdminThere: isAdmin });
    if (account.issuer !== LOCAL_ISSUER) {
      providerLinks.setAllowed(id, visitor.mayEnroll);
      // Someone invited said what they are called; this one, the provider did.
      if (visitor.label !== "" && visitor.label !== account.name) {
        accounts.rename(id, visitor.label);
      }
    }
    if (!isAdmin && !account.isAdmin) links.cancelMadeBy(id);
    return holders.visitorOf(accounts.byId(id) ?? account, { who, isAdmin });
  };

  const arrive = (they: ProviderPerson): Visitor | NotArrived => {
    const { who } = they.visitor;
    const own = personId(who);
    const link = providerLinks.by(who);
    if (link === "broken") return "link-damaged";
    if (link === null) {
      // It was theirs until it was unlinked, or it is damaged: nobody new.
      if (accounts.isTaken(own)) return "account-unlinked";
      return isInFile(who) || !they.visitor.mayEnroll
        ? guest(they)
        : heard(added(they), they);
    }
    const account = accounts.byId(link.personId);
    if (account === null) return "link-damaged";
    // They would be one person by the file, and another by the account.
    if (link.personId !== own && isInFile(who)) return "linked-and-in-the-file";
    if (holders.isDisabled(link.personId)) return "person-disabled";
    return heard(account, they);
  };

  const whyNotToLink = (id: string, { visitor }: ProviderPerson) => {
    const { who } = visitor;
    const own = personId(who);
    if (providerLinks.of(id, provider) !== null) return "already-linked";
    if (isInFile(who)) return "link-in-the-file";
    const link = providerLinks.by(who);
    if (link === "broken" || (link !== null && link.personId !== own)) {
      return "link-of-another";
    }
    if (own === id) return null;
    if (holders.isDisabled(own)) return "link-disabled";
    if ((people.byId(own)?.budgets.length ?? 0) > 0) return "link-has-budgets";
    if ((deps.connections?.listOf(own).length ?? 0) > 0) return "link-has-apps";
    if (!accounts.isTaken(own)) return null;
    const account = accounts.byId(own);
    return account === null || account.isAdmin || accounts.hasAnyPasskey(own)
      ? "link-in-use"
      : null;
  };

  return {
    arrive: (they) => database.transaction(() => arrive(they)),

    linkOf: (id) => providerLinks.of(id, provider),

    identityOf: (visitor, id) =>
      visitor.isGuest ? visitor.who : providerLinks.of(id, provider),

    whyNotToLink,

    link: (id, they) =>
      database.transaction(() => {
        const why = whyNotToLink(id, they);
        if (why !== null) return why;
        const { who, isAdmin } = they.visitor;
        const own = personId(who);
        const isReplaced = own !== id && accounts.remove(own);
        providerLinks.add({
          ...who,
          personId: id,
          label: they.label,
          isAdminThere: isAdmin,
        });
        return { replaced: isReplaced ? own : null };
      }),

    unlink: (id) =>
      database.transaction(() => {
        if (providerLinks.of(id, provider) === null) return "not-linked";
        if (accounts.passkeysOf(id).length === 0) return "last-way-in";
        providerLinks.remove(id);
        // Their group there says nothing of them any more.
        if (accounts.byId(id)?.isAdmin !== true) links.cancelMadeBy(id);
        return "ok";
      }),
  };
}
