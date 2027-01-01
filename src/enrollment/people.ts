// The enrolled people: a row each, and a row for each of their budgets
// (decision 0042). Finds, enrolls, changes and removes them; what it gives
// is plain data, the credentials still sealed.
//
// Whatever is sealed with a budget (seal.ts) is opened and sealed again when
// it changes, and only if it opened: a row that someone changed in the
// database is never made good by a change made here. Each change is one
// transaction. One to a budget makes that budget's revision one more, which
// is how the pool knows which of a person's budgets changed
// (src/principals/pool.ts); the person's own revision goes up with any.

import { createHash } from "node:crypto";
import { budgetId, nameKey } from "../principals/budget-names.js";
import { isIdentity } from "../principals/map.js";
import type { Database, Values } from "../storage/database.js";
import type { Credential, Sealed, SealedTo, Sealer } from "./seal.js";

/** Who someone is at the provider: together, one person. */
export interface Who {
  readonly issuer: string;
  readonly claim: string;
  readonly identity: string;
}

/** One of a person's budgets, and the credential that opens it. */
export interface EnrolledBudget {
  readonly syncId: string;
  /**
   * What the person calls it. Null for a budget never named, which only
   * someone's one budget can be: each of several has a name.
   */
  readonly name: string | null;
  /** The Actual server the credential was given for. */
  readonly serverUrl: string;
  readonly sealed: Sealed;
  readonly writes: boolean;
  readonly revision: number;
  readonly createdAt: string;
  readonly changedAt: string;
}

export interface EnrolledPerson extends Who {
  readonly id: string;
  /** What to show an admin; never compared with anything. */
  readonly label: string;
  /**
   * In the order they were added. None only for someone disabled who took
   * them away.
   */
  readonly budgets: readonly EnrolledBudget[];
  readonly disabled: boolean;
  readonly revision: number;
  readonly createdAt: string;
  readonly changedAt: string;
}

/** A budget, as someone gives it. */
export interface Enrollment {
  readonly label: string;
  readonly serverUrl: string;
  readonly syncId: string;
  readonly credential: Credential;
  /**
   * What to call it, if it is one they don't have yet: needed when they
   * have a budget already, which then needs one too.
   */
  readonly name?: string | null;
  /**
   * For the one budget they have, when it has no name and this one is
   * another: they will have several, so each needs one.
   */
  readonly firstName?: string | null;
}

/** Why a change wasn't made: nothing was written. */
export type NotChanged =
  | "no-such-person"
  /** An admin disabled them (decision 0024), or there is nothing to change. */
  | "disabled"
  /** What is sealed doesn't open: the row was changed or damaged. */
  | "seal-broken"
  | "no-such-budget"
  /** One of several budgets would have no name. */
  | "needs-name"
  /** Two of a person's budgets would have names they could take for each other. */
  | "same-name";

export type Changed = "ok" | NotChanged;

/** Every call may throw, when the database can't be read or written. */
export interface People {
  find(who: Who): EnrolledPerson | null;
  byId(id: string): EnrolledPerson | null;
  /** Everyone, those who enrolled first before. */
  all(): readonly EnrolledPerson[];
  /**
   * Adds someone with this budget; adds it to their budgets; or, for one
   * they have, gives it this credential. A budget added has writes off. One
   * given a credential keeps them, if they were on and it stays at the same
   * server (decision 0023), and keeps its name. Someone whose only budget is
   * at another server has this one in its place (`replacedBy`).
   */
  enroll(who: Who, enrollment: Enrollment): Changed;
  /** The name to show; not a change that matters to a worker. */
  relabel(id: string, label: string): void;
  /** Another name for one of their budgets. */
  rename(id: string, syncId: string, name: string): Changed;
  /** One of their budgets goes. The last one is as `leave`. */
  removeBudget(id: string, syncId: string): Changed;
  setWrites(id: string, syncId: string, writes: boolean): Changed;
  /** Someone with no row, and so nothing enrolled: one that is disabled. */
  stop(who: Who, label: string): void;
  /** As with each way to go below, the apps they connected go too. */
  disable(id: string): Changed;
  /** Someone disabled who took their budgets away is no longer here after it. */
  enable(id: string): Changed;
  /** By the person: the row goes; someone disabled keeps one without budgets. */
  leave(id: string): Changed;
  /** By an admin: the row goes. */
  remove(id: string): Changed;
  /**
   * Seals with the current key whatever another one sealed, all or
   * nothing; the ids of the people with a budget that doesn't open, left as
   * it was.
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

/** Whether two Sync IDs are one budget, as the pool tells them apart. */
const isSameBudget = (a: string, b: string) => budgetId(a) === budgetId(b);

/**
 * The budget that one they pick takes the place of: their only one, when
 * its key is for another Actual server and they picked another. A budget
 * imported into the server they use now has another Sync ID; with one
 * budget, picking another replaced it as the 0.7.0 release did, writes off.
 */
export function replacedBy(
  person: EnrolledPerson,
  serverUrl: string,
  syncId: string,
): EnrolledBudget | null {
  const [only, ...more] = person.budgets;
  if (only === undefined || more.length > 0) return null;
  if (only.serverUrl === serverUrl || isSameBudget(only.syncId, syncId)) {
    return null;
  }
  return only;
}

/** A person's budget by its Sync ID. */
export const budgetOf = (
  person: EnrolledPerson,
  syncId: string,
): EnrolledBudget | undefined =>
  person.budgets.find((budget) => isSameBudget(budget.syncId, syncId));

/** What a budget's seal is bound to. */
export function sealedTo(
  person: EnrolledPerson,
  budget: Omit<EnrolledBudget, "sealed">,
): SealedTo {
  const { id, issuer, claim, identity } = person;
  const { serverUrl, syncId, writes, name } = budget;
  return { id, issuer, claim, identity, serverUrl, syncId, writes, name };
}

/** What a budget has sealed, or null when it doesn't open. */
export function credentialOf(
  person: EnrolledPerson,
  budget: EnrolledBudget,
  sealer: Pick<Sealer, "open">,
): Credential | null {
  return sealer.open(sealedTo(person, budget), budget.sealed);
}

/** Whether a list of names has two that could be taken for each other. */
const hasSameNames = (names: readonly (string | null)[]) => {
  const named = names.flatMap((name) => (name === null ? [] : [name]));
  return new Set(named.map(nameKey)).size < named.length;
};

export interface PeopleDeps {
  readonly database: Database;
  readonly sealer: Sealer;
  readonly now: () => Date;
}

export function createPeople({ database, sealer, now }: PeopleDeps): People {
  const budgetsOf = (id: string) =>
    database
      .all(
        "SELECT * FROM budgets WHERE person_id = :id ORDER BY created_at, rowid",
        { id },
      )
      .map(budgetFrom);

  const personOf = (row: Values | undefined) =>
    row === undefined ? null : personFrom(row, budgetsOf(String(row.id)));

  const byId = (id: string) =>
    personOf(database.get("SELECT * FROM people WHERE id = :id", { id }));

  const find = ({ issuer, claim, identity }: Who) =>
    personOf(
      database.get(
        `SELECT * FROM people
          WHERE issuer = :issuer AND claim = :claim AND identity = :identity`,
        { issuer, claim, identity },
      ),
    );

  /** Writes the person's changeable part, as one more revision. */
  const touch = (person: EnrolledPerson, changes: Partial<EnrolledPerson>) => {
    const { label, disabled } = { ...person, ...changes };
    database.run(
      `UPDATE people SET label = :label, disabled = :disabled,
          revision = revision + 1, changed_at = :changedAt
        WHERE id = :id`,
      {
        id: person.id,
        label,
        disabled: disabled ? 1 : 0,
        changedAt: now().toISOString(),
      },
    );
  };

  const insertBudget = (personId: string, budget: EnrolledBudget) =>
    database.run(
      `INSERT INTO budgets (person_id, sync_id, name, server_url, key_id,
          sealed, writes, revision, created_at, changed_at)
        VALUES (:personId, :syncId, :name, :serverUrl, :keyId, :sealed,
          :writes, :revision, :createdAt, :changedAt)`,
      {
        personId,
        syncId: budget.syncId,
        revision: budget.revision,
        createdAt: budget.createdAt,
        changedAt: budget.changedAt,
        ...changeable(budget),
      },
    );

  /** Writes a budget's changeable part, as one more revision of it. */
  const updateBudget = (
    personId: string,
    budget: EnrolledBudget,
    changedAt: string | null = now().toISOString(),
  ) =>
    database.run(
      `UPDATE budgets SET name = :name, server_url = :serverUrl,
          key_id = :keyId, sealed = :sealed, writes = :writes,
          revision = revision + 1,
          changed_at = coalesce(:changedAt, changed_at)
        WHERE person_id = :personId AND sync_id = :syncId`,
      { personId, syncId: budget.syncId, changedAt, ...changeable(budget) },
    );

  const deleteBudgets = (personId: string) =>
    database.run("DELETE FROM budgets WHERE person_id = :personId", {
      personId,
    });

  /**
   * The apps they connected with this server's own tokens (decision 0054),
   * in the same transaction as what ends their access: one never goes
   * without the other.
   */
  const endConnections = (personId: string) =>
    database.run("DELETE FROM connections WHERE person_id = :personId", {
      personId,
    });

  const removed = (id: string): Changed => {
    endConnections(id);
    deleteBudgets(id);
    database.run("DELETE FROM people WHERE id = :id", { id });
    return "ok";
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

  /** The same, for one of their budgets. */
  const changeBudget = (
    id: string,
    syncId: string,
    how: (person: EnrolledPerson, budget: EnrolledBudget) => Changed,
  ): Changed =>
    change(id, (person) => {
      const budget = budgetOf(person, syncId);
      return budget === undefined ? "no-such-budget" : how(person, budget);
    });

  /**
   * The budget with these changes, its credential sealed again to what it
   * is then; null if it didn't open.
   */
  const resealed = (
    person: EnrolledPerson,
    budget: EnrolledBudget,
    changes: Partial<Pick<EnrolledBudget, "name" | "writes">> = {},
  ): EnrolledBudget | null => {
    const credential = credentialOf(person, budget, sealer);
    if (credential === null) return null;
    const after = { ...budget, ...changes };
    return {
      ...after,
      sealed: sealer.seal(sealedTo(person, after), credential),
    };
  };

  /** Seals it again, and writes it, as a change to the person too. */
  const changed = (
    person: EnrolledPerson,
    budget: EnrolledBudget,
    changes: Partial<Pick<EnrolledBudget, "name" | "writes">>,
  ): Changed => {
    const after = resealed(person, budget, changes);
    if (after === null) return "seal-broken";
    updateBudget(person.id, after);
    touch(person, {});
    return "ok";
  };

  /** A budget new to them, its credential sealed to its row. */
  const newBudget = (
    person: EnrolledPerson,
    { serverUrl, syncId, credential }: Enrollment,
    name: string | null,
    at: Date,
  ): EnrolledBudget => {
    const unsealed = {
      syncId,
      name,
      serverUrl,
      writes: false,
      // From the clock, so that a budget removed and added again never has
      // a revision it had before.
      revision: at.getTime(),
      createdAt: at.toISOString(),
      changedAt: at.toISOString(),
    };
    const sealed = sealer.seal(sealedTo(person, unsealed), credential);
    return { ...unsealed, sealed };
  };

  /** Someone new, with no budget yet. */
  const added = (
    { issuer, claim, identity }: Who,
    label: string,
    disabled: boolean,
  ): EnrolledPerson => {
    const at = now();
    const who = { issuer, claim, identity };
    const person: EnrolledPerson = {
      ...who,
      id: personId(who),
      label,
      budgets: [],
      disabled,
      revision: at.getTime(),
      createdAt: at.toISOString(),
      changedAt: at.toISOString(),
    };
    database.run(
      `INSERT INTO people (id, issuer, claim, identity, label, disabled,
          revision, created_at, changed_at)
        VALUES (:id, :issuer, :claim, :identity, :label, :disabled, :revision,
          :createdAt, :changedAt)`,
      {
        id: person.id,
        issuer: who.issuer,
        claim: who.claim,
        identity: who.identity,
        label: person.label,
        disabled: disabled ? 1 : 0,
        revision: person.revision,
        createdAt: person.createdAt,
        changedAt: person.changedAt,
      },
    );
    return person;
  };

  /** The first budget of someone new; they are added with it. */
  const enrollNew = (who: Who, enrollment: Enrollment): Changed => {
    const person = added(who, enrollment.label, false);
    insertBudget(
      person.id,
      newBudget(
        person,
        enrollment,
        enrollment.name ?? null,
        new Date(person.revision),
      ),
    );
    return "ok";
  };

  /** A new credential for a budget they have. */
  const rekey = (
    person: EnrolledPerson,
    before: EnrolledBudget,
    { serverUrl, credential, label }: Enrollment,
  ): Changed => {
    // A budget that doesn't open may not be what an admin allowed.
    const writes =
      before.writes &&
      before.serverUrl === serverUrl &&
      credentialOf(person, before, sealer) !== null;
    const after = { ...before, serverUrl, writes };
    const sealed = sealer.seal(sealedTo(person, after), credential);
    updateBudget(person.id, { ...after, sealed });
    touch(person, { label });
    return "ok";
  };

  /**
   * Their one budget, at another server, gives way to this one: with its
   * name, and writes off, as the budget is another.
   */
  const replace = (
    person: EnrolledPerson,
    before: EnrolledBudget,
    enrollment: Enrollment,
  ): Changed => {
    database.run(
      "DELETE FROM budgets WHERE person_id = :id AND sync_id = :syncId",
      { id: person.id, syncId: before.syncId },
    );
    insertBudget(person.id, newBudget(person, enrollment, before.name, now()));
    touch(person, { label: enrollment.label });
    return "ok";
  };

  /** Another budget for someone who has some. */
  const add = (person: EnrolledPerson, enrollment: Enrollment): Changed => {
    const name = enrollment.name ?? null;
    if (name === null) return "needs-name";
    const [only, ...more] = person.budgets;
    /** The one they have, named now, when it had no name. */
    let first: EnrolledBudget | null = null;
    if (only !== undefined && more.length === 0 && only.name === null) {
      const firstName = enrollment.firstName ?? null;
      if (firstName === null) return "needs-name";
      first = resealed(person, only, { name: firstName });
      if (first === null) return "seal-broken";
    }
    const names = [
      ...person.budgets.map((budget) =>
        budget === only && first !== null ? first.name : budget.name,
      ),
      name,
    ];
    if (hasSameNames(names)) return "same-name";
    if (first !== null) updateBudget(person.id, first);
    insertBudget(person.id, newBudget(person, enrollment, name, now()));
    touch(person, { label: enrollment.label });
    return "ok";
  };

  return {
    find,
    byId,
    all: () =>
      database
        .all("SELECT * FROM people ORDER BY created_at, id")
        .map((row) => personOf(row))
        .filter((person) => person !== null),

    enroll: (who, enrollment) =>
      database.transaction(() => {
        const { issuer, claim, identity } = who;
        // Refused where they sign in; kept, it would be another's as well.
        if (!isIdentity(identity)) throw new Error("Not an identity");
        const before = find({ issuer, claim, identity });
        if (before === null) {
          return enrollNew({ issuer, claim, identity }, enrollment);
        }
        if (before.disabled) return "disabled";
        // Someone gave their row another id: it is no one's to add to.
        if (before.id !== personId(before)) return "seal-broken";
        const theirs = budgetOf(before, enrollment.syncId);
        if (theirs !== undefined) return rekey(before, theirs, enrollment);
        const old = replacedBy(before, enrollment.serverUrl, enrollment.syncId);
        if (old !== null) return replace(before, old, enrollment);
        return before.budgets.length === 0
          ? // Not disabled, so a row of the database's own making.
            "seal-broken"
          : add(before, enrollment);
      }),

    relabel(id, label) {
      database.run("UPDATE people SET label = :label WHERE id = :id", {
        id,
        label,
      });
    },

    rename: (id, syncId, name) =>
      changeBudget(id, syncId, (person, budget) => {
        const names = person.budgets.map((one) =>
          one === budget ? name : one.name,
        );
        if (hasSameNames(names)) return "same-name";
        return changed(person, budget, { name });
      }),

    removeBudget: (id, syncId) =>
      changeBudget(id, syncId, (person, budget) => {
        if (person.budgets.length === 1) return leave(person);
        database.run(
          "DELETE FROM budgets WHERE person_id = :id AND sync_id = :syncId",
          { id, syncId: budget.syncId },
        );
        touch(person, {});
        return "ok";
      }),

    setWrites: (id, syncId, writes) =>
      changeBudget(id, syncId, (person, budget) =>
        changed(person, budget, { writes }),
      ),

    stop(who, label) {
      added(who, label, true);
    },

    disable: (id) =>
      change(id, (person) => {
        endConnections(id);
        touch(person, { disabled: true });
        return "ok";
      }),

    enable: (id) =>
      change(id, (person) => {
        if (person.budgets.length === 0) return removed(id);
        // Let back in, they are served anew: nothing made before it serves them.
        database.run(
          "UPDATE budgets SET revision = revision + 1 WHERE person_id = :id",
          { id },
        );
        touch(person, { disabled: false });
        return "ok";
      }),

    leave: (id) => change(id, leave),

    remove: (id) => change(id, () => removed(id)),

    resealAll: () =>
      database.transaction(() => {
        const broken = new Set<string>();
        for (const row of database.all(
          "SELECT DISTINCT person_id FROM budgets WHERE key_id <> :current",
          { current: sealer.currentKeyId },
        )) {
          const person = byId(String(row.person_id));
          if (person === null) continue;
          for (const budget of person.budgets) {
            if (budget.sealed.keyId === sealer.currentKeyId) continue;
            const after = resealed(person, budget);
            if (after === null) broken.add(person.id);
            // Not a change the person made: `changedAt` stays.
            else updateBudget(person.id, after, null);
          }
        }
        return [...broken];
      }),
  };

  /** Someone disabled keeps their row, without budgets. */
  function leave(person: EnrolledPerson): Changed {
    if (!person.disabled) return removed(person.id);
    deleteBudgets(person.id);
    touch(person, {});
    return "ok";
  }
}

/** The columns a change to a budget may write. */
function changeable(budget: EnrolledBudget): Values {
  const { name, serverUrl, sealed, writes } = budget;
  return {
    name,
    serverUrl,
    keyId: sealed.keyId,
    sealed: sealed.bytes,
    writes: writes ? 1 : 0,
  };
}

/** A row as a person: the tables are STRICT, so each column has its type. */
function personFrom(
  row: Values,
  budgets: readonly EnrolledBudget[],
): EnrolledPerson {
  return {
    id: String(row.id),
    issuer: String(row.issuer),
    claim: String(row.claim),
    identity: String(row.identity),
    label: String(row.label),
    budgets,
    disabled: row.disabled === 1,
    revision: Number(row.revision),
    createdAt: String(row.created_at),
    changedAt: String(row.changed_at),
  };
}

function budgetFrom(row: Values): EnrolledBudget {
  const { name, sealed } = row;
  return {
    syncId: String(row.sync_id),
    name: typeof name === "string" ? name : null,
    serverUrl: String(row.server_url),
    sealed: {
      keyId: String(row.key_id),
      bytes: sealed instanceof Uint8Array ? sealed : new Uint8Array(),
    },
    writes: row.writes === 1,
    revision: Number(row.revision),
    createdAt: String(row.created_at),
    changedAt: String(row.changed_at),
  };
}
