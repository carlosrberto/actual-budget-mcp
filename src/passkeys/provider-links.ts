// Which account someone opens by signing in at the provider, where people can
// sign in there and with a passkey: a link from who they are there to the
// account. The account's person stays who they were, so a link that is added or
// removed changes nothing of what they have.
//
// And what the provider last said of someone it let in: whether the server's
// rule still allows them. Someone who was invited has no such row, as an admin
// let them in, and not the rule.
//
// Plain rows, each whole or not there (storage/sealed-table.ts). What may be
// linked to what, and all that goes together in one transaction, is for the
// caller to say (enrollment/provider-accounts.ts).

import type { Database } from "../storage/database.js";
import type { RowSealer } from "../storage/row-seal.js";
import { type SealedRow, sealedTable } from "../storage/sealed-table.js";
import type { AccountIdentity } from "./accounts.js";
import { secondsOf } from "./time.js";

export interface ProviderLink extends AccountIdentity {
  /** The account that it opens. */
  readonly personId: string;
  /** What the provider calls them, such as their email address; only shown. */
  readonly label: string;
  /** Whether their group there made them an admin when they last signed in. */
  readonly isAdminThere: boolean;
  readonly linkedAt: number;
}

/** What a sign-in says anew of someone linked. */
export type Heard = Pick<ProviderLink, "label" | "isAdminThere">;

/** The provider people sign in at now, and the claim that says who. */
export type Provider = Omit<AccountIdentity, "identity">;

/** Every call may throw, when the database can't be read or written. */
export interface ProviderLinks {
  /** The account's link to this provider; null for none. */
  of(personId: string, provider: Provider): ProviderLink | null;
  /**
   * The link of who someone is there. `broken` is one that is there and isn't
   * as this server wrote it: it opens nothing, and isn't nobody's either.
   */
  by(who: AccountIdentity): ProviderLink | "broken" | null;
  /** Of whatever provider. */
  all(): readonly ProviderLink[];
  /** In place of any other that the account has. */
  add(link: Omit<ProviderLink, "linkedAt">): void;
  /** Writes what a sign-in said, if there is such a link. */
  hear(who: AccountIdentity, heard: Heard): void;
  /** The account's; whether there was one. */
  remove(personId: string): boolean;
  /** How many are of another provider, or of another claim. */
  countElsewhere(provider: Provider): number;
  /** Whether the rule allowed them, when last heard of; false if never. */
  isAllowed(personId: string): boolean;
  /** What the provider says now; whoever it stops isn't turned off for it yet. */
  setAllowed(personId: string, isAllowed: boolean): void;
  /**
   * Whether they were turned off for the last thing it said, by a start with no
   * provider to ask. Kept, so that it is done once and an admin can undo it.
   */
  wasTurnedOff(personId: string): boolean;
  /** They were, as it doesn't allow them, or said nothing that can be read. */
  noteTurnedOff(personId: string): void;
}

const LINK_COLUMNS = [
  "id",
  "issuer",
  "claim",
  "identity",
  "person_id",
  "label",
  "is_admin_there",
  "linked_at",
] as const;
const ADMISSION_COLUMNS = [
  "person_id",
  "is_allowed",
  "was_turned_off",
  "heard_at",
] as const;

type LinkRow = SealedRow<(typeof LINK_COLUMNS)[number]>;

export interface ProviderLinksDeps {
  readonly database: Database;
  readonly sealer: RowSealer;
  /** The id of who someone is, the same as everywhere else. */
  readonly personIdOf: (who: AccountIdentity) => string;
  readonly now: () => Date;
}

export const providerLinkTables = (
  deps: Pick<ProviderLinksDeps, "database" | "sealer">,
) => ({
  links: sealedTable("provider_links", LINK_COLUMNS, deps),
  admissions: sealedTable("admissions", ADMISSION_COLUMNS, deps),
});

export function createProviderLinks(deps: ProviderLinksDeps): ProviderLinks {
  const { database, personIdOf, now } = deps;
  const { links, admissions } = providerLinkTables(deps);
  const isOf = (link: AccountIdentity, { issuer, claim }: Provider) =>
    link.issuer === issuer && link.claim === claim;

  /** An id that isn't of who the row is of is no one's. */
  const linkOf = (row: LinkRow | null): ProviderLink | null => {
    if (row === null) return null;
    const link = linkFrom(row);
    return personIdOf(link) === row.id ? link : null;
  };

  const by = (who: AccountIdentity) => {
    const id = personIdOf(who);
    const isThere =
      database.get("SELECT 1 FROM provider_links WHERE id = :id", { id }) !==
      undefined;
    if (!isThere) return null;
    return linkOf(links.one("id = :id", { id })) ?? "broken";
  };

  const rowOf = (link: ProviderLink): LinkRow => ({
    id: personIdOf(link),
    issuer: link.issuer,
    claim: link.claim,
    identity: link.identity,
    person_id: link.personId,
    label: link.label,
    is_admin_there: link.isAdminThere ? 1 : 0,
    linked_at: link.linkedAt,
  });

  const all = () =>
    links
      .all("ORDER BY linked_at, rowid")
      .map(linkOf)
      .filter((link) => link !== null);

  const remove = (personId: string) =>
    links.remove("person_id = :personId", { personId }) > 0;

  const admissionOf = (personId: string) =>
    admissions.one("person_id = :personId", { personId });
  const admit = (
    personId: string,
    what: { readonly isAllowed: boolean; readonly wasTurnedOff: boolean },
  ) => {
    // By id alone: one that isn't whole gives way too.
    admissions.remove("person_id = :personId", { personId });
    admissions.add({
      person_id: personId,
      is_allowed: what.isAllowed ? 1 : 0,
      was_turned_off: what.wasTurnedOff ? 1 : 0,
      heard_at: secondsOf(now()),
    });
  };

  return {
    of(personId, provider) {
      const link = linkOf(links.one("person_id = :personId", { personId }));
      return link !== null && isOf(link, provider) ? link : null;
    },
    by,
    add(link) {
      remove(link.personId);
      links.add(rowOf({ ...link, linkedAt: secondsOf(now()) }));
    },
    hear(who, heard) {
      const before = by(who);
      if (before !== null && before !== "broken") {
        links.replace(rowOf({ ...before, ...heard }));
      }
    },
    remove,
    all,
    countElsewhere: (provider) =>
      all().filter((link) => !isOf(link, provider)).length,

    isAllowed: (personId) => admissionOf(personId)?.is_allowed === 1,
    setAllowed: (personId, isAllowed) =>
      admit(personId, { isAllowed, wasTurnedOff: false }),
    wasTurnedOff: (personId) => admissionOf(personId)?.was_turned_off === 1,
    noteTurnedOff: (personId) =>
      admit(personId, { isAllowed: false, wasTurnedOff: true }),
  };
}

const linkFrom = (row: LinkRow): ProviderLink => ({
  issuer: String(row.issuer),
  claim: String(row.claim),
  identity: String(row.identity),
  personId: String(row.person_id),
  label: String(row.label),
  isAdminThere: row.is_admin_there === 1,
  linkedAt: Number(row.linked_at),
});
