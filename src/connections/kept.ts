// All that is kept of connected apps, over the enrollment database, and what
// is removed of it as time goes by.

import type { Log } from "../log/index.js";
import type { Database } from "../storage/database.js";
import type { RowSealer } from "../storage/row-seal.js";
import { keyIdsIn } from "../storage/sealed-table.js";
import { APPS, type AppRows, COPIES, createAppRows } from "./app-rows.js";
import {
  CONNECTIONS,
  type Connections,
  createConnections,
  TOKENS,
} from "./connections.js";
import { type HolderDeps, holderOf } from "./holder.js";
import type { Lifetimes } from "./terms.js";

export interface Kept {
  readonly database: Database;
  readonly connections: Connections;
  readonly appRows: AppRows;
}

export function openKept(deps: {
  readonly database: Database;
  readonly sealer: RowSealer;
  /** This server's address. */
  readonly resource: string;
  readonly lifetimes: Lifetimes;
  readonly now: () => Date;
}): Kept {
  return {
    database: deps.database,
    connections: createConnections(deps),
    appRows: createAppRows(deps),
  };
}

/** The ids of the sealing keys that the rows of apps have. */
export const appKeyIds = (database: Database): readonly string[] =>
  [CONNECTIONS, TOKENS, APPS, COPIES].flatMap((table) =>
    keyIdsIn(database, table),
  );

type Tidied = Pick<Kept, "connections" | "appRows">;

/**
 * Ends whatever is of someone who isn't here any more: taken out of the
 * principals file, which is read only as the server starts, or whose id there
 * is someone else's now. An enrolled person's go as they do
 * (enrollment/people.ts).
 */
export function endThoseGone(
  { connections }: Pick<Kept, "connections">,
  holders: HolderDeps,
): void {
  for (const one of connections.all()) {
    if (holderOf(one, holders).kind === "gone") connections.end(one.id);
  }
}

/** That, and removes what is over. */
export function tidy(kept: Tidied, holders: HolderDeps): void {
  endThoseGone(kept, holders);
  kept.connections.sweep();
  kept.appRows.sweep();
}

const HOUR_MS = 60 * 60_000;

/**
 * Tidies each hour, for as long as the process has other work. As it starts
 * it only ends those of who is gone, and removes nothing for its age: a
 * machine's clock may be far ahead until the network sets it, and what is
 * over by the right one is refused when it is read all the same.
 */
export function keepTidy(kept: Tidied, holders: HolderDeps, log: Log): void {
  const orSay = (work: typeof tidy) => () => {
    try {
      work(kept, holders);
    } catch {
      // Nothing is let in for it: what is over is refused when it is read.
      log.write({
        level: "warn",
        event: "connect",
        outcome: "failed",
        code: "not-tidied",
      });
    }
  };
  orSay(endThoseGone)();
  setInterval(orSay(tidy), HOUR_MS).unref();
}
