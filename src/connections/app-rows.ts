// What is kept of apps in the database: those an admin added, and a copy of
// each document that was read (decision 0054). Each row has a seal
// (storage/row-seal.ts): with another return address, an app that someone
// trusts would hand its codes to whoever changed it.

import type { Database, Values } from "../storage/database.js";
import type { RowSealer, Sealable } from "../storage/row-seal.js";
import type { App } from "./apps.js";
import { sealFrom } from "./connections.js";
import { secondsOf } from "./terms.js";

/** An app an admin added. */
export interface AddedApp extends App {
  /** The id of the admin who did. */
  readonly addedBy: string;
  readonly addedAt: number;
}

/** A document as it was read. */
export interface DocumentCopy {
  readonly app: App;
  readonly readAt: number;
}

/** Every call may throw, when the database can't be read or written. */
export interface AppRows {
  added(id: string): AddedApp | null;
  allAdded(): readonly AddedApp[];
  add(app: Omit<AddedApp, "addedAt">): void;
  /** It goes, and every connection to it, at once; whether it was there. */
  remove(id: string): boolean;
  copyOf(id: string): DocumentCopy | null;
  /** In place of the copy there was. */
  keepCopy(copy: DocumentCopy): void;
  /** Removes the copies no connection needs. */
  sweep(): void;
  /** As `Connections.resealAll`. */
  resealAll(): number;
}

export const APPS = "apps";
export const COPIES = "app_documents";

const sealedApp = (app: AddedApp): readonly Sealable[] => [
  app.id,
  app.name,
  app.returnAddresses[0] ?? "",
  app.secretHash,
  app.addedBy,
  app.addedAt,
];

const sealedCopy = ({ app, readAt }: DocumentCopy): readonly Sealable[] => [
  app.id,
  app.name,
  JSON.stringify(app.returnAddresses),
  readAt,
];

export function createAppRows(deps: {
  readonly database: Database;
  readonly sealer: RowSealer;
  readonly now: () => Date;
}): AppRows {
  const { database, sealer, now } = deps;

  const wholeApp = (row: Values | undefined): AddedApp | null => {
    if (row === undefined) return null;
    const app = appFrom(row);
    return sealer.isWhole(APPS, sealedApp(app), sealFrom(row)) ? app : null;
  };

  const wholeCopy = (row: Values | undefined): DocumentCopy | null => {
    if (row === undefined) return null;
    const copy = copyFrom(row);
    return copy !== null &&
      sealer.isWhole(COPIES, sealedCopy(copy), sealFrom(row))
      ? copy
      : null;
  };

  /** Seals again each row of a table that another key sealed. */
  const reseal = (
    table: typeof APPS | typeof COPIES,
    valuesOf: (row: Values) => readonly Sealable[] | null,
  ): number => {
    let broken = 0;
    for (const row of database.all(
      `SELECT * FROM ${table} WHERE key_id <> :current`,
      { current: sealer.currentKeyId },
    )) {
      const values = valuesOf(row);
      if (values === null) {
        broken += 1;
        continue;
      }
      const { keyId, mac } = sealer.seal(table, values);
      database.run(
        `UPDATE ${table} SET key_id = :keyId, mac = :mac WHERE id = :id`,
        { id: String(row.id), keyId, mac },
      );
    }
    return broken;
  };

  return {
    added: (id) =>
      wholeApp(database.get("SELECT * FROM apps WHERE id = :id", { id })),

    allAdded: () =>
      database
        .all("SELECT * FROM apps ORDER BY added_at, rowid")
        .map(wholeApp)
        .filter((app) => app !== null),

    add(given) {
      const app: AddedApp = { ...given, addedAt: secondsOf(now()) };
      const { keyId, mac } = sealer.seal(APPS, sealedApp(app));
      database.run(
        `INSERT INTO apps (id, name, return_address, secret_hash, added_by,
            added_at, key_id, mac)
          VALUES (:id, :name, :returnAddress, :secretHash, :addedBy, :addedAt,
            :keyId, :mac)`,
        {
          id: app.id,
          name: app.name,
          returnAddress: app.returnAddresses[0] ?? "",
          secretHash: app.secretHash,
          addedBy: app.addedBy,
          addedAt: app.addedAt,
          keyId,
          mac,
        },
      );
    },

    remove: (id) =>
      database.transaction(() => {
        database.run("DELETE FROM connections WHERE app_id = :id", { id });
        return database.run("DELETE FROM apps WHERE id = :id", { id }) > 0;
      }),

    copyOf: (id) =>
      wholeCopy(
        database.get("SELECT * FROM app_documents WHERE id = :id", { id }),
      ),

    keepCopy(copy) {
      const { app } = copy;
      const { keyId, mac } = sealer.seal(COPIES, sealedCopy(copy));
      database.run(
        `INSERT OR REPLACE INTO app_documents (id, name, return_addresses,
            read_at, key_id, mac)
          VALUES (:id, :name, :returnAddresses, :readAt, :keyId, :mac)`,
        {
          id: app.id,
          name: app.name,
          returnAddresses: JSON.stringify(app.returnAddresses),
          readAt: copy.readAt,
          keyId,
          mac,
        },
      );
    },

    sweep() {
      database.run(
        `DELETE FROM app_documents
          WHERE id NOT IN (SELECT app_id FROM connections)`,
      );
    },

    resealAll: () =>
      database.transaction(
        () =>
          reseal(APPS, (row) => {
            const app = wholeApp(row);
            return app === null ? null : sealedApp(app);
          }) +
          reseal(COPIES, (row) => {
            const copy = wholeCopy(row);
            return copy === null ? null : sealedCopy(copy);
          }),
      ),
  };
}

function appFrom(row: Values): AddedApp {
  return {
    id: String(row.id),
    name: String(row.name),
    returnAddresses: [String(row.return_address)],
    secretHash: row.secret_hash === null ? null : String(row.secret_hash),
    addedBy: String(row.added_by),
    addedAt: Number(row.added_at),
  };
}

/** Null when its list isn't one, which only a change in the file makes it. */
function copyFrom(row: Values): DocumentCopy | null {
  let addresses: unknown;
  try {
    addresses = JSON.parse(String(row.return_addresses));
  } catch {
    return null;
  }
  if (
    !Array.isArray(addresses) ||
    !addresses.every((one) => typeof one === "string")
  ) {
    return null;
  }
  return {
    app: {
      id: String(row.id),
      name: String(row.name),
      returnAddresses: addresses,
      secretHash: null,
    },
    readAt: Number(row.read_at),
  };
}
