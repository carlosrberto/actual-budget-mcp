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
import { isInFile } from "./in-file.js";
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
  /** The account came from the provider set now, as somebody else there. */
  | "link-not-the-same"
  /** The account came by a provider's rule, which refused it when last asked. */
  | "link-not-allowed"
  | "link-damaged"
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
  readonly holders: Pick<
    AccountHolders,
    "visitorOf" | "isDisabled" | "isByFile"
  >;
  readonly provider: Provider;
}

export function createProviderAccounts(
  deps: ProviderAccountsDeps,
): ProviderAccounts {
  const { people, holders, provider } = deps;
  const { accounts, links, providerLinks, database } = deps.kept;

  /**
   * Someone with no account, or none that is used: in the file, or whom the rule
   * doesn't allow.
   */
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
    // They would be one person by the file, and another by the account.
    if (link !== null && link.personId !== own && isInFile(deps.file, who)) {
      return "linked-and-in-the-file";
    }
    if (holders.isByFile(who)) return guest(they);
    if (link === null) {
      // It was theirs until it was unlinked, or it is damaged: nobody new.
      if (accounts.isTaken(own)) return "account-unlinked";
      return they.visitor.mayEnroll ? heard(added(they), they) : guest(they);
    }
    const account = accounts.byId(link.personId);
    if (account === null) return "link-damaged";
    if (holders.isDisabled(link.personId)) return "person-disabled";
    return heard(account, they);
  };

  /**
   * Why an account links to nobody else at the provider. By a colleague's,
   * someone the rule stopped would be let in again under their own name: so one
   * of the provider set now links only to who it is there, and one of a provider
   * set before only if that one still allowed it.
   */
  const whyNotAnother = (id: string) => {
    const account = accounts.byId(id);
    if (account === null) return "link-not-the-same";
    const { issuer, claim } = account;
    if (issuer === LOCAL_ISSUER) return null;
    if (issuer === provider.issuer && claim === provider.claim) {
      return "link-not-the-same";
    }
    return providerLinks.isAllowed(id) ? null : "link-not-allowed";
  };

  const whyNotToLink = (id: string, { visitor }: ProviderPerson) => {
    const { who } = visitor;
    const own = personId(who);
    if (providerLinks.of(id, provider) !== null) return "already-linked";
    if (own !== id) {
      const why = whyNotAnother(id);
      if (why !== null) return why;
      if (isInFile(deps.file, who)) return "link-in-the-file";
    }
    const link = providerLinks.by(who);
    if (link === "broken") return "link-damaged";
    if (link !== null && link.personId !== own) return "link-of-another";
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
        // Who made them is nobody now, whether it was an account or a guest.
        if (own !== id) links.cancelMadeBy(own);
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
