// The accounts of people who sign in to this server itself, and the passkeys
// that open each. A passkey points at a person, and who that person is never
// changes: their Actual keys are sealed to it (enrollment/seal.ts), so they
// keep their budgets whatever they sign in with.
//
// Plain rows over the database, each whole or not there
// (storage/sealed-table.ts). What goes together in one transaction is for the
// caller to say.

import type { Database } from "../storage/database.js";
import type { RowSealer } from "../storage/row-seal.js";
import { type SealedRow, sealedTable } from "../storage/sealed-table.js";
import { secondsOf } from "./time.js";
import type { Checked } from "./webauthn.js";

/** Who someone is, for all of this server: one of these, one person. */
export interface AccountIdentity {
  readonly issuer: string;
  readonly claim: string;
  readonly identity: string;
}

/**
 * The issuer and the claim of someone whom no provider knows. A provider's
 * issuer is always a URL (auth/oidc-config.ts), so none can be this one.
 */
export const LOCAL_ISSUER = "passkey";
const LOCAL_CLAIM = "account";

export interface Account extends AccountIdentity {
  /** Their id in all of this server, and in its log. */
  readonly personId: string;
  /** What they called themselves; never compared with anything. */
  readonly name: string;
  /** The mark that other admins can change. */
  readonly isAdmin: boolean;
  /** What their passkeys carry of whose they are: random, and no name. */
  readonly handle: string;
  readonly createdAt: number;
}

export interface Passkey extends Checked {
  readonly personId: string;
  /** The host it was made for: it works at no other. */
  readonly rpId: string;
  /** What its person calls it. */
  readonly name: string;
  /** What it is kept in, as far as it says; only to be read. */
  readonly keptIn: string | null;
  readonly transports: readonly string[];
  readonly backedUp: boolean;
  readonly createdAt: number;
  readonly usedAt: number | null;
}

/** How many one person may have: the browser is sent the list of them. */
export const MAX_PASSKEYS = 10;

/** Every call may throw, when the database can't be read or written. */
export interface Accounts {
  byId(personId: string): Account | null;
  byHandle(handle: string): Account | null;
  /** Those who came first before. */
  all(): readonly Account[];
  /** For someone new: their first passkey is asked for before they are kept. */
  newHandle(): string;
  /** Someone new, whom no provider knows. */
  addLocal(name: string, isAdmin: boolean, handle?: string): Account;
  /** Someone a provider knows, who stays who they are there. */
  addOf(who: AccountIdentity, name: string, since?: Date): Account;
  /** Whether that id has an account, or one that isn't whole. */
  isTaken(personId: string): boolean;
  rename(personId: string, name: string): void;
  setAdmin(personId: string, isAdmin: boolean): void;
  /** With their passkeys, codes and links; whether they were there. */
  remove(personId: string): boolean;
  /** Theirs that work at this address, the first made before. */
  passkeysOf(personId: string): readonly Passkey[];
  /** Whether they have one, for whatever address. */
  hasAnyPasskey(personId: string): boolean;
  passkey(id: string): Passkey | null;
  /** How many there are for another address, which none can use here. */
  countElsewhere(): number;
  /**
   * False when a passkey by that id is here already, whosever it is, or they
   * have as many as they may.
   */
  addPasskey(passkey: Omit<Passkey, "rpId" | "createdAt" | "usedAt">): boolean;
  renamePasskey(personId: string, id: string, name: string): boolean;
  /** One that is this person's; whether it was. */
  removePasskey(personId: string, id: string): boolean;
  /** All of theirs, those for another address too. */
  removePasskeys(personId: string): void;
  countUse(
    id: string,
    now: { readonly counter: number; readonly backedUp: boolean },
  ): void;
}

const ACCOUNT_COLUMNS = [
  "person_id",
  "issuer",
  "claim",
  "identity",
  "name",
  "is_admin",
  "handle",
  "created_at",
] as const;
const PASSKEY_COLUMNS = [
  "id",
  "person_id",
  "public_key",
  "rp_id",
  "name",
  "kept_in",
  "transports",
  "backed_up",
  "counter",
  "created_at",
  "used_at",
] as const;

type AccountRow = SealedRow<(typeof ACCOUNT_COLUMNS)[number]>;
type PasskeyRow = SealedRow<(typeof PASSKEY_COLUMNS)[number]>;

export interface AccountsDeps {
  readonly database: Database;
  readonly sealer: RowSealer;
  /** The host this server's page is at. */
  readonly rpId: string;
  /** The id of who someone is, the same as everywhere else. */
  readonly personIdOf: (who: AccountIdentity) => string;
  readonly random: (size: number) => Buffer;
  readonly now: () => Date;
}

const IDENTITY_BYTES = 16;
const HANDLE_BYTES = 32;

export const accountTables = (
  deps: Pick<AccountsDeps, "database" | "sealer">,
) => ({
  accounts: sealedTable("accounts", ACCOUNT_COLUMNS, deps),
  passkeys: sealedTable("passkeys", PASSKEY_COLUMNS, deps),
});

export function createAccounts(deps: AccountsDeps): Accounts {
  const { database, rpId, now } = deps;
  const { accounts, passkeys } = accountTables(deps);

  /** An id that isn't of who the row is of is no one's (enrollment/list.ts). */
  const accountOf = (row: AccountRow | null): Account | null => {
    if (row === null) return null;
    const account = accountFrom(row);
    return deps.personIdOf(account) === account.personId ? account : null;
  };
  const byId = (id: string) =>
    accountOf(accounts.one("person_id = :id", { id }));

  const passkeysOf = (personId: string) =>
    passkeys
      .all(
        "WHERE person_id = :personId AND rp_id = :rpId ORDER BY created_at, rowid",
        { personId, rpId },
      )
      .map(passkeyFrom);
  const passkey = (id: string): Passkey | null => {
    const row = passkeys.one("id = :id AND rp_id = :rpId", { id, rpId });
    return row === null ? null : passkeyFrom(row);
  };
  const change = (id: string, changes: Partial<Passkey>) => {
    const before = passkey(id);
    if (before === null) return false;
    passkeys.replace(passkeyRow({ ...before, ...changes }));
    return true;
  };

  const newHandle = () => deps.random(HANDLE_BYTES).toString("base64url");

  const add = (
    { issuer, claim, identity }: AccountIdentity,
    given: Pick<Account, "name" | "isAdmin" | "handle">,
    since = now(),
  ): Account => {
    const who = { issuer, claim, identity };
    const account: Account = {
      ...who,
      ...given,
      personId: deps.personIdOf(who),
      createdAt: secondsOf(since),
    };
    accounts.add(accountRow(account));
    return account;
  };
  const changeAccount = (personId: string, changes: Partial<Account>) => {
    const before = byId(personId);
    if (before !== null)
      accounts.replace(accountRow({ ...before, ...changes }));
  };

  return {
    byId,
    byHandle: (handle) =>
      accountOf(accounts.one("handle = :handle", { handle })),
    all: () =>
      accounts
        .all("ORDER BY created_at, rowid")
        .map(accountOf)
        .filter((account) => account !== null),

    newHandle,

    addLocal: (name, isAdmin, handle = newHandle()) =>
      add(
        {
          issuer: LOCAL_ISSUER,
          claim: LOCAL_CLAIM,
          identity: deps.random(IDENTITY_BYTES).toString("hex"),
        },
        { name, isAdmin, handle },
      ),
    addOf: (who, name, since) =>
      add(who, { name, isAdmin: false, handle: newHandle() }, since),
    isTaken: (id) =>
      database.get("SELECT 1 FROM accounts WHERE person_id = :id", { id }) !==
      undefined,
    rename: (personId, name) => changeAccount(personId, { name }),
    setAdmin: (personId, isAdmin) => changeAccount(personId, { isAdmin }),

    remove: (id) => accounts.remove("person_id = :id", { id }) > 0,

    passkeysOf,
    hasAnyPasskey: (personId) =>
      passkeys.one("person_id = :personId", { personId }) !== null,
    passkey,
    countElsewhere: () => passkeys.all("WHERE rp_id <> :rpId", { rpId }).length,

    addPasskey(given) {
      // By id alone: one that isn't whole, or is for another address, is there.
      const taken = database.get("SELECT 1 FROM passkeys WHERE id = :id", {
        id: given.id,
      });
      if (
        taken !== undefined ||
        passkeysOf(given.personId).length >= MAX_PASSKEYS
      ) {
        return false;
      }
      const createdAt = secondsOf(now());
      passkeys.add(passkeyRow({ ...given, rpId, createdAt, usedAt: null }));
      return true;
    },

    renamePasskey: (personId, id, name) =>
      passkey(id)?.personId === personId && change(id, { name }),

    removePasskey: (personId, id) =>
      passkeys.remove("id = :id AND person_id = :personId", { id, personId }) >
      0,

    removePasskeys(personId) {
      passkeys.remove("person_id = :personId", { personId });
    },

    countUse(id, { counter, backedUp }) {
      change(id, { counter, backedUp, usedAt: secondsOf(now()) });
    },
  };
}

function accountFrom(row: AccountRow): Account {
  return {
    personId: String(row.person_id),
    issuer: String(row.issuer),
    claim: String(row.claim),
    identity: String(row.identity),
    name: String(row.name),
    isAdmin: row.is_admin === 1,
    handle: String(row.handle),
    createdAt: Number(row.created_at),
  };
}

const accountRow = (account: Account): AccountRow => ({
  person_id: account.personId,
  issuer: account.issuer,
  claim: account.claim,
  identity: account.identity,
  name: account.name,
  is_admin: account.isAdmin ? 1 : 0,
  handle: account.handle,
  created_at: account.createdAt,
});

function passkeyFrom(row: PasskeyRow): Passkey {
  return {
    id: String(row.id),
    personId: String(row.person_id),
    publicKey: new Uint8Array(Buffer.from(String(row.public_key), "base64url")),
    rpId: String(row.rp_id),
    name: String(row.name),
    keptIn: row.kept_in === null ? null : String(row.kept_in),
    // Whole, so as it was written below.
    transports: String(row.transports).split(" ").filter(Boolean),
    backedUp: row.backed_up === 1,
    counter: Number(row.counter),
    createdAt: Number(row.created_at),
    usedAt: row.used_at === null ? null : Number(row.used_at),
  };
}

const passkeyRow = (passkey: Passkey): PasskeyRow => ({
  id: passkey.id,
  person_id: passkey.personId,
  public_key: Buffer.from(passkey.publicKey).toString("base64url"),
  rp_id: passkey.rpId,
  name: passkey.name,
  kept_in: passkey.keptIn,
  transports: passkey.transports.join(" "),
  backed_up: passkey.backedUp ? 1 : 0,
  counter: passkey.counter,
  created_at: passkey.createdAt,
  used_at: passkey.usedAt,
});
