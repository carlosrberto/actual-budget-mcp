// The maker of this server's tokens, put together as the server starts it
// (decision 0054). Loaded only with the `oauth` mode, as it loads
// oidc-provider.

import type { Database } from "../enrollment/database.js";
import type { RandomBytes } from "../enrollment/key-file.js";
import { createGate, createQuota } from "../enrollment/limits.js";
import type { Log } from "../log/index.js";
import type { Addresses } from "./addresses.js";
import { createAppFinder } from "./app-finder.js";
import type { AppRows } from "./app-rows.js";
import {
  type AuthorizationServer,
  type AuthorizationServerDeps,
  createAuthorizationServer,
} from "./authorization-server.js";
import { createCarefulFetch, type ReadDocument } from "./careful-fetch.js";
import type { Connections } from "./connections.js";
import { createHeldWrites } from "./held-writes.js";
import { type HolderDeps, holderOf } from "./holder.js";
import type { SigningKey } from "./signing-key.js";
import type { Lifetimes } from "./terms.js";

/** Documents read at once, and in a minute, for everyone. */
const DOCUMENTS_AT_ONCE = 4;
const DOCUMENTS_A_MINUTE = 30;
const MINUTE_MS = 60_000;

export interface StartDeps {
  readonly addresses: Addresses;
  readonly key: SigningKey;
  readonly lifetimes: Lifetimes;
  /** The documents whose apps may connect; null for any. */
  readonly allowedApps: readonly string[] | null;
  readonly database: Database;
  readonly connections: Connections;
  readonly appRows: AppRows;
  readonly holders: HolderDeps;
  readonly askAt: AuthorizationServerDeps["askAt"];
  readonly refusalPage: AuthorizationServerDeps["refusalPage"];
  /** How a document is read: with care, but in a test. */
  readonly read?: ReadDocument;
  readonly log: Log;
  readonly now: () => Date;
  readonly random: RandomBytes;
}

export function startAuthorizationServer(deps: StartDeps): AuthorizationServer {
  const { addresses, key, lifetimes, connections, holders, now } = deps;
  return createAuthorizationServer({
    addresses,
    key,
    lifetimes,
    connections,
    apps: createAppFinder({
      rows: deps.appRows,
      read: deps.read ?? createCarefulFetch(),
      gate: createGate(DOCUMENTS_AT_ONCE),
      quota: createQuota(DOCUMENTS_A_MINUTE, MINUTE_MS, now),
      allowed: deps.allowedApps,
      now,
    }),
    held: createHeldWrites(deps.database),
    isHere(connection) {
      const holder = holderOf(connection, holders);
      // Someone who isn't served now keeps the app: what stops them may be a
      // setting that is mended, and `/mcp` refuses them until then.
      if (holder.kind !== "unavailable") return holder.kind !== "gone";
      throw new Error("the people can't be read now");
    },
    askAt: deps.askAt,
    refusalPage: deps.refusalPage,
    log: deps.log,
    now,
    random: deps.random,
  });
}
