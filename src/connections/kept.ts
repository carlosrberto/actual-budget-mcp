// All that is kept of connected apps, over the enrollment database, and what
// is removed of it as time goes by.

import type { Database } from "../enrollment/database.js";
import type { RowSealer } from "../enrollment/row-seal.js";
import type { Log } from "../log/index.js";
import { type AppRows, createAppRows } from "./app-rows.js";
import { type Connections, createConnections } from "./connections.js";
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

/**
 * Removes what is over, and whatever is of someone who isn't here any more:
 * taken out of the principals file, which is read only as the server starts, or
 * whose id there is someone else's now.
 * An enrolled person's go as they do (enrollment/people.ts).
 */
export function tidy(
  { connections, appRows }: Pick<Kept, "connections" | "appRows">,
  holders: HolderDeps,
): void {
  for (const one of connections.all()) {
    if (holderOf(one, holders).kind === "gone") connections.end(one.id);
  }
  connections.sweep();
  appRows.sweep();
}

const HOUR_MS = 60 * 60_000;

/** Tidies now and each hour, for as long as the process has other work. */
export function keepTidy(
  kept: Pick<Kept, "connections" | "appRows">,
  holders: HolderDeps,
  log: Log,
): void {
  const now = () => {
    try {
      tidy(kept, holders);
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
  now();
  setInterval(now, HOUR_MS).unref();
}
