// Which app a client ID is: one an admin added, or one whose document this
// reads. What can't be known now is an AppUnreadableError, and never "no such
// app": Claude Code throws its tokens away at that answer.
//
// A document is read only for someone who connects its app. An app that turns
// in a code, renews or leaves was let in, so there is a copy, and it is used
// however old it is: an outage of an app's maker, or of this server's way
// out, disconnects no one, and nobody has this server read an address by
// asking for a token.
//
// Someone who connects an app gets it as it is now, or as it was up to
// `COPY_GOOD_S` ago when it can't be read.
//
// A copy is in memory until someone lets the app in, and only then in the
// database: what a stranger has this read leaves nothing there.
//
// Strangers share a limit on how many documents are read. The apps people
// do use aren't in it (`isTheirs`), or a stranger could use it up and stop
// every connection: each of those is read by one request at a time, and not
// again for a minute after it failed, which is limit enough for the few
// there are.

import type { Gate, Quota } from "../enrollment/limits.js";
import type { AppRows, DocumentCopy } from "./app-rows.js";
import {
  type App,
  AppNotAllowedError,
  AppUnreadableError,
  documentHost,
  isKnownDocument,
  isKnownHost,
} from "./apps.js";
import type { ReadDocument } from "./careful-fetch.js";
import { appFromDocument, isDocumentAddress } from "./document.js";
import { createExpiring } from "./expiring.js";
import { REQUEST_S, secondsOf } from "./terms.js";

const HOUR_S = 60 * 60;
/** For as long, a document isn't read again. */
const COPY_FRESH_S = HOUR_S;
/** And for as long it will do when it can't be. */
const COPY_GOOD_S = 7 * 24 * HOUR_S;
/** For as long, one that couldn't be read isn't tried again. */
const FAILED_S = 60;
const MAX_IN_MEMORY = 200;
/** Of those someone just let in, which only who signed in can add to. */
const MAX_LET_IN = 1000;

export interface AppFinder {
  /**
   * The app that asks to be connected, or null when there is none by that
   * ID. The only one of these that may read a document.
   */
  toConnect(id: string): Promise<App | null>;
  /** One that says it was let in: a code or a token has yet to prove it. */
  connected(id: string): App | null;
  /**
   * Someone lets it in, as they were just shown it: nothing is read, so that
   * nothing can change meanwhile. Its copy waits for it to come for its
   * tokens. Null when it is none any more.
   */
  letIn(id: string): App | null;
  /**
   * It came: the copy goes to the database, in the transaction that its
   * connection begins in, or neither does.
   */
  keep(id: string): void;
  /**
   * Whether whoever runs the server, or this server's own list of makers,
   * stands for it. Anyone can be any other.
   */
  isTrusted(id: string): boolean;
}

export interface AppFinderDeps {
  readonly rows: Pick<AppRows, "added" | "copyOf" | "keepCopy">;
  readonly read: ReadDocument;
  /** How many strangers' documents are read at once, and how often. */
  readonly gate: Gate;
  readonly quota: Quota;
  /** The documents whose apps may connect; null for any. */
  readonly allowed: readonly string[] | null;
  readonly now: () => Date;
}

export function createAppFinder(deps: AppFinderDeps): AppFinder {
  const { rows, read, gate, quota, allowed, now } = deps;
  const copies = () =>
    createExpiring<DocumentCopy>({
      lifeS: COPY_GOOD_S,
      max: MAX_IN_MEMORY,
      now,
    });
  /** Apart, so that no number of the second pushes out one of the first. */
  const theirs = copies();
  const strangers = copies();
  const inMemory = (id: string) => theirs.get(id) ?? strangers.get(id);
  const justLetIn = createExpiring<DocumentCopy>({
    lifeS: REQUEST_S,
    max: MAX_LET_IN,
    now,
  });
  /** Why each couldn't be read, for the log. */
  const failed = createExpiring<string>({
    lifeS: FAILED_S,
    max: MAX_IN_MEMORY,
    now,
  });
  const beingRead = new Map<string, Promise<App>>();

  /** Of the apps people use here, as far as can be told from its address. */
  const isTheirs = (id: string) =>
    isKnownDocument(id) ||
    allowed?.includes(id) === true ||
    rows.copyOf(id) !== null;

  const textOf = (id: string): Promise<string> => {
    if (isTheirs(id)) return read(id);
    const reading = quota.take("strangers") ? gate.run(() => read(id)) : null;
    if (reading === null) throw new AppUnreadableError("too-many-documents");
    return reading;
  };

  const readOnce = async (id: string): Promise<App> => {
    const text = textOf(id);
    try {
      const app = appFromDocument(id, await text);
      // Its maker may mend it: nothing is known of the app until then.
      if (app === null) throw new AppUnreadableError("document-malformed");
      const copy = { app, readAt: secondsOf(now()) };
      (isTheirs(id) ? theirs : strangers).set(id, copy);
      if (rows.copyOf(id) !== null) rows.keepCopy(copy);
      return app;
    } catch (thrown) {
      if (thrown instanceof AppUnreadableError) failed.set(id, thrown.code);
      throw thrown;
    }
  };

  /** Everyone who asks at once waits for the same one. */
  const readNow = async (id: string): Promise<App> => {
    const under = beingRead.get(id);
    if (under !== undefined) return under;
    const before = failed.get(id);
    if (before !== undefined) throw new AppUnreadableError(before);
    const reading = readOnce(id).finally(() => beingRead.delete(id));
    beingRead.set(id, reading);
    return reading;
  };

  return {
    async toConnect(id) {
      if (!isDocumentAddress(id)) return rows.added(id);
      // Those it let in before stay, until their person or an admin ends them.
      if (allowed !== null && !allowed.includes(id)) {
        throw new AppNotAllowedError();
      }
      const copy = inMemory(id) ?? rows.copyOf(id);
      if (copy === null) return readNow(id);
      const age = secondsOf(now()) - copy.readAt;
      if (age < COPY_FRESH_S) return copy.app;
      try {
        return await readNow(id);
      } catch (thrown) {
        if (thrown instanceof AppUnreadableError && age < COPY_GOOD_S) {
          return copy.app;
        }
        throw thrown;
      }
    },

    connected(id) {
      if (!isDocumentAddress(id)) return rows.added(id);
      const copy = justLetIn.get(id) ?? rows.copyOf(id) ?? inMemory(id);
      if (copy === undefined) throw new AppUnreadableError("no-copy");
      return copy.app;
    },

    letIn(id) {
      if (!isDocumentAddress(id)) return rows.added(id);
      const copy = inMemory(id) ?? rows.copyOf(id);
      if (copy === null) throw new AppUnreadableError("no-copy");
      justLetIn.set(id, copy);
      return copy.app;
    },

    keep(id) {
      if (!isDocumentAddress(id)) return;
      const copy = justLetIn.get(id);
      const kept = rows.copyOf(id);
      if (copy === undefined) {
        if (kept === null) throw new AppUnreadableError("no-copy");
      } else if (kept === null || kept.readAt < copy.readAt) {
        rows.keepCopy(copy);
      }
    },

    isTrusted(id) {
      if (!isDocumentAddress(id)) return rows.added(id) !== null;
      return (
        allowed?.includes(id) === true || isKnownHost(documentHost(id) ?? "")
      );
    },
  };
}
