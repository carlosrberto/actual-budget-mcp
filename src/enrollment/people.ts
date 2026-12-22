// The enrolled people: one row each. Finds, enrolls, changes and removes
// them; what it gives is plain data, the credential still sealed.
//
// Whatever is sealed with a row (seal.ts) is opened and sealed again when
// it changes, and only if it opened: a row that someone changed in the
// database is never made good by a change made here. Each change is one
// transaction, and makes the row's revision one more, which is how the
// pool knows (src/principals/pool.ts).

import { createHash } from "node:crypto";
import { isIdentity } from "../principals/map.js";
import type { Database, Values } from "./database.js";
import type { Credential, Sealed, SealedTo, Sealer } from "./seal.js";

/** Who someone is at the provider: together, one person. */
export interface Who {
  readonly issuer: string;
  readonly claim: string;
  readonly identity: string;
}

export interface EnrolledPerson extends Who {
  readonly id: string;
  /** What to show an admin; never compared with anything. */
  readonly label: string;
  /** The Actual server the credential was given for. */
  readonly serverUrl: string;
  /** The budget and the credential; null for someone disabled who took it away. */
  readonly stored: { readonly syncId: string; readonly sealed: Sealed } | null;
  readonly writes: boolean;
  readonly disabled: boolean;
  readonly revision: number;
  readonly createdAt: string;
  readonly changedAt: string;
}

export interface Enrollment {
  readonly label: string;
  readonly serverUrl: string;
  readonly syncId: string;
  readonly credential: Credential;
}

/** Why a change wasn't made: nothing was written. */
export type NotChanged =
  | "no-such-person"
  /** An admin disabled them (decision 0024). */
  | "disabled"
  /** What is sealed doesn't open: the row was changed or damaged. */
  | "seal-broken";

export type Changed = "ok" | NotChanged;

/** Every call may throw, when the database can't be read or written. */
export interface People {
  find(who: Who): EnrolledPerson | null;
  byId(id: string): EnrolledPerson | null;
  /** Everyone, those who enrolled first before. */
  all(): readonly EnrolledPerson[];
  /**
   * Adds someone, or replaces their credential and budget. Writes are off,
   * unless they had them on for this very budget (decision 0023).
   */
  enroll(who: Who, enrollment: Enrollment): Changed;
  /** The name to show; not a change that matters to a worker. */
  relabel(id: string, label: string): void;
  setWrites(id: string, writes: boolean): Changed;
  disable(id: string): Changed;
  /** Someone disabled who took their key away is no longer here after it. */
  enable(id: string): Changed;
  /** By the person: the row goes; someone disabled keeps an empty one. */
  leave(id: string): Changed;
  /** By an admin: the row goes. */
  remove(id: string): Changed;
  /**
   * Seals with the current key whatever another one sealed, all or
   * nothing; the ids of those that don't open, left as they were.
   */
  resealAll(): readonly string[];
}

/** The same for one person each time, and says nothing of who they are. */
export function personId({ issuer, claim, identity }: Who): string {
  const hash = createHash("sha256").update(
    JSON.stringify([issuer, claim, identity]),
  );
  return `u-${hash.digest("hex").slice(0, 16)}`;
}

export interface PeopleDeps {
  readonly database: Database;
  readonly sealer: Sealer;
  readonly now: () => Date;
}

export function createPeople({ database, sealer, now }: PeopleDeps): People {
  const byId = (id: string) =>
    personFrom(database.get("SELECT * FROM people WHERE id = :id", { id }));

  const find = ({ issuer, claim, identity }: Who) =>
    personFrom(
      database.get(
        `SELECT * FROM people
          WHERE issuer = :issuer AND claim = :claim AND identity = :identity`,
        { issuer, claim, identity },
      ),
    );

  /** Writes the row's changeable part, as one more revision. */
  const update = (person: EnrolledPerson) =>
    database.run(
      `UPDATE people SET label = :label, server_url = :serverUrl,
          sync_id = :syncId, key_id = :keyId, sealed = :sealed,
          writes = :writes, disabled = :disabled,
          revision = revision + 1, changed_at = :changedAt
        WHERE id = :id`,
      { id: person.id, changedAt: person.changedAt, ...changeable(person) },
    );

  const insert = (person: EnrolledPerson) => {
    const { id, issuer, claim, identity, revision, createdAt, changedAt } =
      person;
    database.run(
      `INSERT INTO people (id, issuer, claim, identity, label, server_url,
          sync_id, key_id, sealed, writes, disabled, revision,
          created_at, changed_at)
        VALUES (:id, :issuer, :claim, :identity, :label, :serverUrl,
          :syncId, :keyId, :sealed, :writes, :disabled, :revision,
          :createdAt, :changedAt)`,
      {
        id,
        issuer,
        claim,
        identity,
        revision,
        createdAt,
        changedAt,
        ...changeable(person),
      },
    );
  };

  /** Reads a person and changes them, in one transaction. */
  const change = (
    id: string,
    how: (person: EnrolledPerson) => Changed,
  ): Changed =>
    database.transaction(() => {
      const person = byId(id);
      return person === null ? "no-such-person" : how(person);
    });

  const changed = (person: EnrolledPerson): Changed => {
    update({ ...person, changedAt: now().toISOString() });
    return "ok";
  };

  const removed = (id: string): Changed => {
    database.run("DELETE FROM people WHERE id = :id", { id });
    return "ok";
  };

  /** The person with their credential sealed again; null if it didn't open. */
  const resealed = (
    person: EnrolledPerson,
    writes = person.writes,
  ): EnrolledPerson | null => {
    const credential = credentialOf(person, sealer);
    if (credential === null || person.stored === null) return null;
    const { syncId } = person.stored;
    const sealed = sealer.seal({ ...person, syncId, writes }, credential);
    return { ...person, writes, stored: { syncId, sealed } };
  };

  return {
    find,
    byId,
    all: () =>
      database
        .all("SELECT * FROM people ORDER BY created_at, id")
        .map(personFrom)
        .filter((person) => person !== null),

    enroll: ({ issuer, claim, identity }, enrollment) =>
      database.transaction(() => {
        const who = { issuer, claim, identity };
        // Refused where they sign in; kept, it would be another's as well.
        if (!isIdentity(identity)) throw new Error("Not an identity");
        const before = find(who);
        if (before?.disabled) return "disabled";
        const id = personId(who);
        // Someone gave their row another id: it is no one's to add to.
        if (before !== null && before.id !== id) return "seal-broken";
        const { label, serverUrl, syncId, credential } = enrollment;
        // A row that doesn't open may not be what an admin allowed.
        const writes =
          before?.writes === true &&
          before.serverUrl === serverUrl &&
          before.stored?.syncId === syncId &&
          credentialOf(before, sealer) !== null;
        const sealed = sealer.seal(
          { ...who, id, serverUrl, syncId, writes },
          credential,
        );
        const at = now();
        const person: EnrolledPerson = {
          ...who,
          id,
          label,
          serverUrl,
          stored: { syncId, sealed },
          writes,
          disabled: false,
          // From the clock, so that someone who left and came back never
          // has a revision they had before.
          revision: at.getTime(),
          createdAt: at.toISOString(),
          changedAt: at.toISOString(),
        };
        if (before === null) insert(person);
        else update(person);
        return "ok";
      }),

    relabel(id, label) {
      database.run("UPDATE people SET label = :label WHERE id = :id", {
        id,
        label,
      });
    },

    setWrites: (id, writes) =>
      change(id, (person) => {
        // Nothing to allow: a row without a key is a disabled person's.
        if (person.stored === null) return "disabled";
        const after = resealed(person, writes);
        return after === null ? "seal-broken" : changed(after);
      }),

    disable: (id) =>
      change(id, (person) => changed({ ...person, disabled: true })),

    enable: (id) =>
      change(id, (person) =>
        person.stored === null
          ? removed(id)
          : changed({ ...person, disabled: false }),
      ),

    leave: (id) =>
      change(id, (person) =>
        person.disabled
          ? changed({ ...person, stored: null, writes: false })
          : removed(id),
      ),

    remove: (id) => change(id, () => removed(id)),

    resealAll: () =>
      database.transaction(() => {
        const broken: string[] = [];
        for (const row of database.all(
          "SELECT * FROM people WHERE key_id <> :current",
          { current: sealer.currentKeyId },
        )) {
          const person = personFrom(row);
          if (person === null) continue;
          const after = resealed(person);
          if (after === null) broken.push(person.id);
          // Not a change the person made: `changedAt` stays.
          else update(after);
        }
        return broken;
      }),
  };
}

/** What a person's row has sealed, or null when it doesn't open or there is nothing. */
export function credentialOf(
  person: EnrolledPerson,
  sealer: Pick<Sealer, "open">,
): Credential | null {
  if (person.stored === null) return null;
  const { syncId, sealed } = person.stored;
  const to: SealedTo = { ...person, syncId };
  return sealer.open(to, sealed);
}

/** The columns a change may write. */
function changeable(person: EnrolledPerson): Values {
  const { label, serverUrl, stored, writes, disabled } = person;
  return {
    label,
    serverUrl,
    syncId: stored?.syncId ?? null,
    keyId: stored?.sealed.keyId ?? null,
    sealed: stored?.sealed.bytes ?? null,
    writes: writes ? 1 : 0,
    disabled: disabled ? 1 : 0,
  };
}

/** A row as a person: the table is STRICT, so each column has its type. */
function personFrom(row: Values | undefined): EnrolledPerson | null {
  if (row === undefined) return null;
  const { sync_id: syncId, key_id: keyId, sealed: bytes } = row;
  return {
    id: String(row.id),
    issuer: String(row.issuer),
    claim: String(row.claim),
    identity: String(row.identity),
    label: String(row.label),
    serverUrl: String(row.server_url),
    stored:
      typeof syncId === "string" &&
      typeof keyId === "string" &&
      bytes instanceof Uint8Array
        ? { syncId, sealed: { keyId, bytes } }
        : null,
    writes: row.writes === 1,
    disabled: row.disabled === 1,
    revision: Number(row.revision),
    createdAt: String(row.created_at),
    changedAt: String(row.changed_at),
  };
}
