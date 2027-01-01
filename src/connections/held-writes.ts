// Holds what a request writes until it is known how it ended, and keeps it
// all at once or not at all, before the answer goes (decision 0054).
//
// oidc-provider 9.16.4 renews with several writes, one after another
// (lib/actions/grants/refresh_token.js): it marks the old refresh token
// used, then saves the new one. If the second failed, the old one would be
// used up and the app would have no other: its connection would be lost.
//
// Node's AsyncLocalStorage says which request a write is of, as the library
// calls its storage without saying so.

import { AsyncLocalStorage } from "node:async_hooks";
import type { Database } from "../enrollment/database.js";

export interface Write {
  /** What it does to the database; synchronous, and it may throw. */
  readonly change: () => void;
  /** Once all of them are kept: for what is in memory, and the log. */
  readonly after?: () => void;
}

/** One request's. */
export interface Held {
  /** Keeps all of it, in one transaction; or none, and throws. */
  keep(): void;
  /** Nothing of it is kept, and what was done in memory is undone. */
  drop(): void;
}

export interface HeldWrites {
  /** Runs `work`, whose writes wait in the `Held` it is given. */
  hold<T>(work: (held: Held) => Promise<T>): Promise<T>;
  /** Waits if a request holds it; otherwise it is made now. */
  write(write: Write): void;
  /** What to do if nothing is kept: for a change in memory made already. */
  onDrop(undo: () => void): void;
  /**
   * The request that holds its writes here, to remember something by for as
   * long as it lasts; null outside one.
   */
  current(): object | null;
}

export function createHeldWrites(
  database: Pick<Database, "transaction">,
): HeldWrites {
  const requests = new AsyncLocalStorage<{
    writes: Write[];
    undos: (() => void)[];
  }>();

  const keepAll = (writes: readonly Write[]) => {
    if (writes.length === 0) return;
    database.transaction(() => {
      for (const { change } of writes) change();
    });
    for (const { after } of writes) after?.();
  };

  return {
    hold(work) {
      const request = {
        writes: [] as Write[],
        undos: [] as (() => void)[],
      };
      const drop = () => {
        request.writes = [];
        for (const undo of request.undos.splice(0).reverse()) undo();
      };
      return requests.run(request, () =>
        work({
          drop,
          keep() {
            try {
              keepAll(request.writes.splice(0));
            } catch (thrown) {
              drop();
              throw thrown;
            }
            request.undos = [];
          },
        }),
      );
    },
    write(write) {
      const request = requests.getStore();
      if (request === undefined) keepAll([write]);
      else request.writes.push(write);
    },
    onDrop(undo) {
      requests.getStore()?.undos.push(undo);
    },
    current: () => requests.getStore() ?? null,
  };
}
