// Which app a client ID is: one an admin added, or one whose document this
// reads. What can't be known now is an AppUnreadableError, and never "no such
// app": Claude Code throws its tokens away at that answer.
//
// A renewal uses the copy that was kept, however old, and asks nobody: an
// outage of an app's maker, or of this server's way out, disconnects no one.
// Someone who connects an app gets it as it is now, or as it was up to
// `COPY_GOOD_S` ago when it can't be read.
//
// A copy is in memory until someone lets the app in, and only then in the
// database: what a stranger has this read leaves nothing there.

import type { Gate, Quota } from "../enrollment/limits.js";
import type { AppRows, DocumentCopy } from "./app-rows.js";
import { type App, AppNotAllowedError, AppUnreadableError } from "./apps.js";
import type { ReadDocument } from "./careful-fetch.js";
import { appFromDocument, isDocumentAddress } from "./document.js";
import { createExpiring } from "./expiring.js";
import { secondsOf } from "./terms.js";

const HOUR_S = 60 * 60;
/** For as long, a document isn't read again. */
const COPY_FRESH_S = HOUR_S;
/** And for as long it will do when it can't be. */
const COPY_GOOD_S = 7 * 24 * HOUR_S;
const MAX_IN_MEMORY = 200;

export type Purpose =
  /** Someone is asked whether to let it in. */
  | "connect"
  /** It already was: it turns in a code, renews or leaves. */
  | "renew";

export interface AppFinder {
  /** The app, or null when there is none by that ID. */
  find(id: string, purpose: Purpose): Promise<App | null>;
  /** Someone let it in: what was read of it goes to the database. */
  keep(id: string): void;
}

export interface AppFinderDeps {
  readonly rows: Pick<AppRows, "added" | "copyOf" | "keepCopy">;
  readonly read: ReadDocument;
  /** How many documents are read at once, and how often, for everyone. */
  readonly gate: Gate;
  readonly quota: Quota;
  /** The documents whose apps may connect; null for any. */
  readonly allowed: readonly string[] | null;
  readonly now: () => Date;
}

export function createAppFinder(deps: AppFinderDeps): AppFinder {
  const { rows, read, gate, quota, allowed, now } = deps;
  const inMemory = createExpiring<DocumentCopy>({
    lifeS: COPY_GOOD_S,
    max: MAX_IN_MEMORY,
    now,
  });

  const readNow = async (id: string): Promise<App> => {
    if (!quota.take("documents")) {
      throw new AppUnreadableError("too-many-documents");
    }
    const text = await (gate.run(() => read(id)) ??
      Promise.reject(new AppUnreadableError("too-many-documents")));
    const app = appFromDocument(id, text);
    // Its maker may mend it: nothing is known of the app until then.
    if (app === null) throw new AppUnreadableError("document-malformed");
    const copy = { app, readAt: secondsOf(now()) };
    inMemory.set(id, copy);
    if (rows.copyOf(id) !== null) rows.keepCopy(copy);
    return app;
  };

  return {
    async find(id, purpose) {
      if (!isDocumentAddress(id)) return rows.added(id);
      // Those it let in before stay, until their person or an admin ends them.
      if (purpose === "connect" && allowed !== null && !allowed.includes(id)) {
        throw new AppNotAllowedError();
      }
      const copy = inMemory.get(id) ?? rows.copyOf(id);
      if (copy === null) return readNow(id);
      const age = secondsOf(now()) - copy.readAt;
      if (purpose === "renew" || age < COPY_FRESH_S) return copy.app;
      try {
        return await readNow(id);
      } catch (thrown) {
        if (thrown instanceof AppUnreadableError && age < COPY_GOOD_S) {
          return copy.app;
        }
        throw thrown;
      }
    },
    keep(id) {
      const copy = inMemory.get(id);
      if (copy !== undefined) rows.keepCopy(copy);
    },
  };
}
