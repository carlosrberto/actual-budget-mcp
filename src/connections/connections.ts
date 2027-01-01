// The apps people connected: a row for each connection, and one for each of
// its refresh tokens, by the token's hash (decision 0054). Every row that is
// read is checked against its seal (storage/row-seal.ts), and one that
// isn't as this server wrote it is as if it weren't there.
//
// When a connection is over isn't kept but worked out, from when it began
// and when its tokens were made: a shorter life in the settings counts at
// once for those there are.
//
// A refresh token that was replaced is kept, so that using it again is seen.
// For `GRACE_S` it still works, as an app may renew twice at once or never
// get an answer: so one token may have a few children, and each row says
// which one its token replaced. Once one of the children is itself renewed,
// the app has shown which one it kept: the others are spent at once, with no
// grace, and so is their parent. Otherwise someone who saw one renewal could
// make a second line of tokens, which nothing would ever tie to the app's.
// Whoever uses a spent one isn't the app, or has a token that someone else
// used too: it ends the connection.
//
// The methods that several changes are made with (`begin`, `addToken`,
// `replaceToken`) are to be called inside one transaction, which is the
// caller's (held-writes.ts).

import { createHash } from "node:crypto";
import type { Database, Values } from "../storage/database.js";
import type { RowSeal, RowSealer, Sealable } from "../storage/row-seal.js";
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
  /** Of no more use: using it is a theft's sign, and ends the connection. */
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

/**
 * A spent token was used, or one was used more often than an app would: its
 * connection has to end. Nothing of the request that used it may be kept.
 */
export class TokenSpentError extends Error {
  override readonly name = "TokenSpentError";
  constructor(readonly connectionId: string) {
    super("A refresh token was used that is spent.");
  }
}

/** Every call may throw, when the database can't be read or written. */
export interface Connections {
  /** One that is there, whole, for this address, and not over. */
  find(id: string): Connection | null;
  findToken(token: string): KnownToken | null;
  /** Adds one. It needs a token in the same transaction, or a sweep takes it. */
  begin(connection: Connection): void;
  /**
   * `replaces` is the token it is given for, null for a connection's first.
   * Throws a ConnectionGoneError when its connection isn't there, and a
   * TokenSpentError when that one was replaced too many times.
   */
  addToken(token: string, connectionId: string, replaces: string | null): void;
  /**
   * The first time alone counts: using it again makes its grace no longer.
   * Throws a TokenSpentError for one that is spent by now: two requests may
   * both have found theirs good, and only here is one before the other.
   */
  replaceToken(token: string): void;
  /** Whether it was there. */
  end(id: string): boolean;
  /** Ends one that is this person's; whether it was. */
  endOf(personId: string, id: string): boolean;
  /** How many. */
  endAllOf(personId: string): number;
  /**
   * By their id alone, which may have been someone else's: whoever shows them
   * to a person compares `identity` first (enrollment/page-apps.ts, `appsOf`).
   */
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

/** Kept of each connection's replaced or spent tokens: the newest. */
const MAX_USED = 1000;
/**
 * How many may replace one token. An app renews with it once, or a few times
 * at once; whoever does more ends the connection. As the rest of a token's
 * family is spent once one of them is renewed, this is also how many of a
 * connection's tokens are good and not yet used: none is dropped for room.
 */
const MAX_CHILDREN = 10;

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
  /** The hash of the one it was given for; null for the first. */
  readonly replaces: string | null;
  readonly replacedAt: number | null;
  /** One of its family was kept instead: it has no grace. */
  readonly spent: boolean;
}

/** With whose it is, so that it can't be put under another's connection. */
const sealedToken = (row: TokenRow, personId: string): readonly Sealable[] => [
  row.hash,
  row.connectionId,
  personId,
  row.issuedAt,
  row.replaces,
  row.replacedAt,
  row.spent ? 1 : 0,
];

export const CONNECTIONS = "connections";
export const TOKENS = "refresh_tokens";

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

  /** What changes of a token that is there. */
  const markToken = (row: TokenRow, personId: string) => {
    const seal = sealer.seal(TOKENS, sealedToken(row, personId));
    database.run(
      `UPDATE refresh_tokens SET replaced_at = :replacedAt, spent = :spent,
          key_id = :keyId, mac = :mac
        WHERE hash = :hash`,
      {
        hash: row.hash,
        replacedAt: row.replacedAt,
        spent: row.spent ? 1 : 0,
        ...columnsOf(seal),
      },
    );
  };

  /**
   * Whether it is no more good. By the clock alone, whatever this server did
   * meanwhile: a minute given again at a start would be one for the token
   * before the last of every connection, however old it is.
   */
  const isSpent = ({ replacedAt, spent }: TokenRow) =>
    spent || (replacedAt !== null && replacedAt + GRACE_S <= nowS());

  /** The token it replaced, and the others that replaced the same one. */
  const spendFamily = (row: TokenRow, personId: string) => {
    if (row.replaces === null) return;
    for (const other of database.all(
      `SELECT * FROM refresh_tokens
        WHERE connection_id = :connectionId AND hash <> :hash AND spent = 0
          AND (hash = :replaces OR replaces = :replaces)`,
      {
        connectionId: row.connectionId,
        hash: row.hash,
        replaces: row.replaces,
      },
    )) {
      const relative = tokenFrom(other);
      // One that isn't whole is good for nothing, and isn't made whole here.
      if (
        sealer.isWhole(TOKENS, sealedToken(relative, personId), sealFrom(other))
      ) {
        markToken({ ...relative, spent: true }, personId);
      }
    }
  };

  const childrenOf = (hash: string): number =>
    Number(
      database.get(
        "SELECT count(*) AS n FROM refresh_tokens WHERE replaces = :hash",
        { hash },
      )?.n,
    );

  /** Never one that is good: using an old one again is then not seen. */
  const trim = (connectionId: string) => {
    database.run(
      `DELETE FROM refresh_tokens WHERE hash IN (
        SELECT hash FROM refresh_tokens
        WHERE connection_id = :connectionId
          AND (replaced_at IS NOT NULL OR spent = 1)
        ORDER BY issued_at DESC, rowid DESC LIMIT -1 OFFSET :most)`,
      { connectionId, most: MAX_USED },
    );
  };

  const expiresAt = (issuedAt: number, { beganAt }: Connection) =>
    Math.min(issuedAt + IDLE_S, beganAt + lifetimes.connectionS);

  return {
    find,

    findToken(token) {
      const found = wholeToken(token);
      if (found === null) return null;
      const { known, connection } = found;
      const { issuedAt } = known;
      return {
        connection,
        issuedAt,
        expiresAt: expiresAt(issuedAt, connection),
        isSpent: isSpent(known),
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

    addToken(token, connectionId, replaces) {
      const connection = find(connectionId);
      if (connection === null) throw new ConnectionGoneError();
      const parent = replaces === null ? null : hashOf(replaces);
      if (parent !== null && childrenOf(parent) >= MAX_CHILDREN) {
        throw new TokenSpentError(connectionId);
      }
      const row: TokenRow = {
        hash: hashOf(token),
        connectionId,
        issuedAt: nowS(),
        replaces: parent,
        replacedAt: null,
        spent: false,
      };
      const seal = sealer.seal(TOKENS, sealedToken(row, connection.personId));
      database.run(
        `INSERT INTO refresh_tokens (hash, connection_id, issued_at, replaces,
            replaced_at, spent, key_id, mac)
          VALUES (:hash, :connectionId, :issuedAt, :replaces, NULL, 0,
            :keyId, :mac)`,
        {
          hash: row.hash,
          connectionId,
          issuedAt: row.issuedAt,
          replaces: parent,
          ...columnsOf(seal),
        },
      );
      trim(connectionId);
    },

    replaceToken(token) {
      const found = wholeToken(token);
      if (found === null) throw new ConnectionGoneError();
      const { known, connection } = found;
      if (isSpent(known)) throw new TokenSpentError(connection.id);
      if (known.replacedAt !== null) return;
      markToken({ ...known, replacedAt: nowS() }, connection.personId);
      spendFamily(known, connection.personId);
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
    replaces: row.replaces === null ? null : String(row.replaces),
    replacedAt: row.replaced_at === null ? null : Number(row.replaced_at),
    spent: row.spent !== 0,
  };
}
