// The apps people connected: a row for each connection, and one for each of
// its refresh tokens, by the token's hash (decision 0054). Every row that is
// read is checked against its seal (enrollment/row-seal.ts), and one that
// isn't as this server wrote it is as if it weren't there.
//
// When a connection is over isn't kept but worked out, from when it began
// and when its tokens were made: a shorter life in the settings counts at
// once for those there are.
//
// A refresh token that was replaced is kept, so that using it again is seen.
// For `GRACE_S` it still works; after that, whoever has it isn't the app, or
// the app's was stolen, and `isSpent` says so.
//
// The methods that several changes are made with (`begin`, `addToken`,
// `replaceToken`) are to be called inside one transaction, which is the
// caller's (held-writes.ts).

import { createHash } from "node:crypto";
import type { Database, Values } from "../enrollment/database.js";
import type { RowSeal, RowSealer, Sealable } from "../enrollment/row-seal.js";
import { GRACE_S, IDLE_S, type Lifetimes, secondsOf } from "./terms.js";

/** An app that someone let reach their budgets. */
export interface Connection {
  readonly id: string;
  /** Whose budgets: a person's id in the directory. */
  readonly personId: string;
  /**
   * Who that person was at the provider (holder.ts): an id of the
   * principals file may be given to someone else, and this isn't theirs.
   */
  readonly identity: string;
  /** The app's client ID. */
  readonly appId: string;
  /** Its name as it was when they allowed it. */
  readonly appName: string;
  /** Where the app was sent back to: the host alone. */
  readonly returnHost: string;
  /** The address its tokens are for. */
  readonly resource: string;
  readonly beganAt: number;
}

/** A refresh token there is a row for, and what it renews. */
export interface KnownToken {
  readonly connection: Connection;
  readonly issuedAt: number;
  /** When it stops working if it isn't used. */
  readonly expiresAt: number;
  /** Replaced, and for longer than the grace: using it is a theft's sign. */
  readonly isSpent: boolean;
}

/** One of a person's connections, as the page lists them. */
export interface ListedConnection {
  readonly id: string;
  /** As `Connection.identity`: the same id may have been someone else's. */
  readonly identity: string;
  readonly appId: string;
  readonly appName: string;
  readonly returnHost: string;
  readonly since: Date;
  /** When the app last renewed, which is about once an hour of use. */
  readonly lastUsed: Date;
}

/** The connection ended while it was being renewed. */
export class ConnectionGoneError extends Error {
  override readonly name = "ConnectionGoneError";
}

/** Every call may throw, when the database can't be read or written. */
export interface Connections {
  /** One that is there, whole, for this address, and not over. */
  find(id: string): Connection | null;
  findToken(token: string): KnownToken | null;
  /** Adds one. It needs a token in the same transaction, or a sweep takes it. */
  begin(connection: Connection): void;
  /** Throws a ConnectionGoneError when its connection isn't there. */
  addToken(token: string, connectionId: string): void;
  /** The first time alone counts: using it again makes its grace no longer. */
  replaceToken(token: string): void;
  /** Whether it was there. */
  end(id: string): boolean;
  /** Ends one that is this person's; whether it was. */
  endOf(personId: string, id: string): boolean;
  /** How many. */
  endAllOf(personId: string): number;
  listOf(personId: string): readonly ListedConnection[];
  /** Everyone's that are there, whole and not over. */
  all(): readonly Connection[];
  /** Removes what is over. */
  sweep(): void;
  /**
   * Seals with the current key whatever another one sealed, all or nothing;
   * how many rows weren't whole, and were left as they were.
   */
  resealAll(): number;
}

export interface ConnectionsDeps {
  readonly database: Database;
  readonly sealer: RowSealer;
  /** This server's address: a connection made for another isn't one here. */
  readonly resource: string;
  readonly lifetimes: Lifetimes;
  readonly now: () => Date;
}

/** Kept of each connection's replaced tokens: the newest. */
const MAX_REPLACED = 1000;
/** And of those not replaced: an app renews with one, or a few at once. */
const MAX_LIVE = 50;

/** Tokens have 256 bits of chance in them, so a plain hash is enough. */
export const hashOf = (token: string): string =>
  createHash("sha256").update(token, "utf8").digest("base64url");

const sealedConnection = (one: Connection): readonly Sealable[] => [
  one.id,
  one.personId,
  one.identity,
  one.appId,
  one.appName,
  one.returnHost,
  one.resource,
  one.beganAt,
];

interface TokenRow {
  readonly hash: string;
  readonly connectionId: string;
  readonly issuedAt: number;
  readonly replacedAt: number | null;
}

/** With whose it is, so that it can't be put under another's connection. */
const sealedToken = (row: TokenRow, personId: string): readonly Sealable[] => [
  row.hash,
  row.connectionId,
  personId,
  row.issuedAt,
  row.replacedAt,
];

const CONNECTIONS = "connections";
const TOKENS = "refresh_tokens";

export function createConnections(deps: ConnectionsDeps): Connections {
  const { database, sealer, resource, lifetimes, now } = deps;
  const nowS = () => secondsOf(now());

  const isOver = ({ beganAt }: Connection) =>
    beganAt + lifetimes.connectionS <= nowS();

  const connectionRow = (id: string) =>
    database.get("SELECT * FROM connections WHERE id = :id", { id });

  const wholeConnection = (row: Values | undefined): Connection | null => {
    if (row === undefined) return null;
    const connection = connectionFrom(row);
    return sealer.isWhole(
      CONNECTIONS,
      sealedConnection(connection),
      sealFrom(row),
    )
      ? connection
      : null;
  };

  const find = (id: string): Connection | null => {
    const connection = wholeConnection(connectionRow(id));
    return connection === null ||
      connection.resource !== resource ||
      isOver(connection)
      ? null
      : connection;
  };

  const tokenRow = (token: string) =>
    database.get("SELECT * FROM refresh_tokens WHERE hash = :hash", {
      hash: hashOf(token),
    });

  /** The token's row, and its connection, if both are whole. */
  const wholeToken = (token: string) => {
    const row = tokenRow(token);
    if (row === undefined) return null;
    const known = tokenFrom(row);
    const connection = find(known.connectionId);
    return connection !== null &&
      sealer.isWhole(
        TOKENS,
        sealedToken(known, connection.personId),
        sealFrom(row),
      )
      ? { known, connection }
      : null;
  };

  const writeToken = (row: TokenRow, personId: string, sql: string) => {
    const seal = sealer.seal(TOKENS, sealedToken(row, personId));
    database.run(sql, {
      hash: row.hash,
      connectionId: row.connectionId,
      issuedAt: row.issuedAt,
      replacedAt: row.replacedAt,
      ...columnsOf(seal),
    });
  };

  const trim = (connectionId: string) => {
    for (const [which, most] of [
      ["replaced_at IS NOT NULL", MAX_REPLACED],
      ["replaced_at IS NULL", MAX_LIVE],
    ] as const) {
      database.run(
        `DELETE FROM refresh_tokens WHERE hash IN (
          SELECT hash FROM refresh_tokens
          WHERE connection_id = :connectionId AND ${which}
          ORDER BY issued_at DESC, rowid DESC LIMIT -1 OFFSET :most)`,
        { connectionId, most },
      );
    }
  };

  const expiresAt = (issuedAt: number, { beganAt }: Connection) =>
    Math.min(issuedAt + IDLE_S, beganAt + lifetimes.connectionS);

  return {
    find,

    findToken(token) {
      const found = wholeToken(token);
      if (found === null) return null;
      const { known, connection } = found;
      const { issuedAt, replacedAt } = known;
      return {
        connection,
        issuedAt,
        expiresAt: expiresAt(issuedAt, connection),
        isSpent: replacedAt !== null && replacedAt + GRACE_S <= nowS(),
      };
    },

    begin(connection) {
      const seal = sealer.seal(CONNECTIONS, sealedConnection(connection));
      database.run(
        `INSERT INTO connections (id, person_id, identity, app_id, app_name,
            return_host, resource, began_at, key_id, mac)
          VALUES (:id, :personId, :identity, :appId, :appName, :returnHost,
            :resource, :beganAt, :keyId, :mac)`,
        { ...connection, ...columnsOf(seal) },
      );
    },

    addToken(token, connectionId) {
      const connection = find(connectionId);
      if (connection === null) throw new ConnectionGoneError();
      writeToken(
        {
          hash: hashOf(token),
          connectionId,
          issuedAt: nowS(),
          replacedAt: null,
        },
        connection.personId,
        `INSERT INTO refresh_tokens (hash, connection_id, issued_at,
            replaced_at, key_id, mac)
          VALUES (:hash, :connectionId, :issuedAt, :replacedAt, :keyId, :mac)`,
      );
      trim(connectionId);
    },

    replaceToken(token) {
      const found = wholeToken(token);
      if (found === null) throw new ConnectionGoneError();
      const { known, connection } = found;
      if (known.replacedAt !== null) return;
      writeToken(
        { ...known, replacedAt: nowS() },
        connection.personId,
        `UPDATE refresh_tokens SET connection_id = :connectionId,
            issued_at = :issuedAt, replaced_at = :replacedAt,
            key_id = :keyId, mac = :mac
          WHERE hash = :hash`,
      );
    },

    end: (id) =>
      database.run("DELETE FROM connections WHERE id = :id", { id }) > 0,

    endOf: (personId, id) =>
      database.run(
        "DELETE FROM connections WHERE id = :id AND person_id = :personId",
        { id, personId },
      ) > 0,

    endAllOf: (personId) =>
      database.run("DELETE FROM connections WHERE person_id = :personId", {
        personId,
      }),

    listOf: (personId) =>
      database
        .all(
          `SELECT c.*, max(t.issued_at) AS last_used
            FROM connections c JOIN refresh_tokens t ON t.connection_id = c.id
            WHERE c.person_id = :personId
            GROUP BY c.id ORDER BY c.began_at, c.rowid`,
          { personId },
        )
        .flatMap((row) => {
          const connection = find(String(row.id));
          const lastUsed = Number(row.last_used);
          if (
            connection === null ||
            connection.personId !== personId ||
            expiresAt(lastUsed, connection) <= nowS()
          ) {
            return [];
          }
          const { id, identity, appId, appName, returnHost, beganAt } =
            connection;
          return [
            {
              id,
              identity,
              appId,
              appName,
              returnHost,
              since: new Date(beganAt * 1000),
              lastUsed: new Date(lastUsed * 1000),
            },
          ];
        }),

    all: () =>
      database
        .all("SELECT id FROM connections ORDER BY began_at, rowid")
        .map(({ id }) => find(String(id)))
        .filter((one) => one !== null),

    sweep() {
      const at = nowS();
      database.transaction(() => {
        database.run("DELETE FROM connections WHERE began_at <= :oldest", {
          oldest: at - lifetimes.connectionS,
        });
        database.run("DELETE FROM refresh_tokens WHERE issued_at <= :oldest", {
          oldest: at - IDLE_S,
        });
        database.run(
          `DELETE FROM connections
            WHERE id NOT IN (SELECT connection_id FROM refresh_tokens)`,
        );
      });
    },

    resealAll: () =>
      database.transaction(() => {
        const current = { current: sealer.currentKeyId };
        // The tokens first: whose each is comes from its connection, which
        // has to be whole as it was sealed.
        let broken = 0;
        for (const row of database.all(
          "SELECT * FROM refresh_tokens WHERE key_id <> :current",
          current,
        )) {
          const known = tokenFrom(row);
          const connection = wholeConnection(connectionRow(known.connectionId));
          if (
            connection === null ||
            !sealer.isWhole(
              TOKENS,
              sealedToken(known, connection.personId),
              sealFrom(row),
            )
          ) {
            broken += 1;
            continue;
          }
          const seal = sealer.seal(
            TOKENS,
            sealedToken(known, connection.personId),
          );
          database.run(
            `UPDATE refresh_tokens SET key_id = :keyId, mac = :mac
              WHERE hash = :hash`,
            { hash: known.hash, ...columnsOf(seal) },
          );
        }
        for (const row of database.all(
          "SELECT * FROM connections WHERE key_id <> :current",
          current,
        )) {
          const connection = wholeConnection(row);
          if (connection === null) {
            broken += 1;
            continue;
          }
          const seal = sealer.seal(CONNECTIONS, sealedConnection(connection));
          database.run(
            "UPDATE connections SET key_id = :keyId, mac = :mac WHERE id = :id",
            { id: connection.id, ...columnsOf(seal) },
          );
        }
        return broken;
      }),
  };
}

const columnsOf = ({ keyId, mac }: RowSeal): Values => ({ keyId, mac });

/** The seal a row has; the tables are STRICT, so each column has its type. */
export function sealFrom(row: Values): RowSeal {
  const { key_id, mac } = row;
  return {
    keyId: String(key_id),
    mac: mac instanceof Uint8Array ? mac : new Uint8Array(),
  };
}

function connectionFrom(row: Values): Connection {
  return {
    id: String(row.id),
    personId: String(row.person_id),
    identity: String(row.identity),
    appId: String(row.app_id),
    appName: String(row.app_name),
    returnHost: String(row.return_host),
    resource: String(row.resource),
    beganAt: Number(row.began_at),
  };
}

function tokenFrom(row: Values): TokenRow {
  return {
    hash: String(row.hash),
    connectionId: String(row.connection_id),
    issuedAt: Number(row.issued_at),
    replacedAt: row.replaced_at === null ? null : Number(row.replaced_at),
  };
}
