// Who is signed in to the page: in memory only (decision 0022). A session
// is found by the hash of its cookie, so nothing here opens one. Plain logic
// over a clock and random bytes.

import { createHash, timingSafeEqual } from "node:crypto";
import type { ListedBudget } from "../actual/types.js";
import { budgetId } from "../principals/budget-names.js";
import type { RandomBytes } from "../storage/key-file.js";
import type { PersonLookup } from "./sign-in.js";
import type { Visitor } from "./visitor.js";

export const IDLE_MS = 15 * 60_000;
export const LIFE_MS = 60 * 60_000;
/** How long someone who showed it is them needn't show it again. */
export const PROVED_MS = 5 * 60_000;
/** Of one person; the oldest goes first. */
export const MAX_PER_PERSON = 5;

/**
 * How long a pasted key is kept, at most: while it opens a budget they could
 * still add, and it hasn't been tried too often.
 */
export const KEY_MS = 10 * 60_000;
/**
 * How many times a budget may be tried with one pasted key: each downloads
 * it. Past it the key is forgotten, and pasting it again is counted.
 */
export const MAX_TRIES = 5;

export interface PastedKey {
  readonly apiKey: string;
  /** Those it opens. */
  readonly budgets: readonly ListedBudget[];
}

export interface Session {
  readonly visitor: Visitor;
  /** The person's, whether or not they are enrolled; for the log. */
  readonly personId: string;
  /** What a form of this session must bring. */
  readonly formToken: string;
}

export interface Sessions {
  /**
   * Makes one; its cookie's value, which is kept nowhere. `provedAt` is when
   * they showed it is them, if that wasn't just now.
   */
  begin(visitor: Visitor, provedAt?: number): string;
  /** They go on to this request of an app once they can; null for none. */
  waitFor(session: Session, requestId: string | null): void;
  waitingFor(session: Session): string | null;
  /** The session of a cookie, which this counts as used; null when over. */
  find(cookie: string): Session | null;
  /** Whether it hasn't ended, for whoever waited meanwhile. */
  isOn(session: Session): boolean;
  /** Whether they showed it is them a short while ago, as by signing in. */
  hasProved(session: Session): boolean;
  /** They did again: now, or when it says. */
  prove(session: Session, at?: number): void;
  /** Keeps a key that was checked, instead of the one before. */
  keepKey(session: Session, key: PastedKey): void;
  /** The budgets of the key kept, to pick from; null when there is none. */
  budgetsOf(session: Session): readonly ListedBudget[] | null;
  /** The key kept, whole; null when there is none. */
  keyOf(session: Session): PastedKey | null;
  /**
   * Takes one budget off those of the key kept: it was given the key, so
   * picking it again would only download it again.
   */
  takeFromKey(session: Session, syncId: string): void;
  /** Counts one try of a budget with the key kept. */
  countTry(session: Session): void;
  forgetKey(session: Session): void;
  end(session: Session): void;
  /** Ends the same person's others. */
  endOthersOf(session: Session): void;
  /** Ends all of one person's: an admin stopped them. */
  endAllOf(personId: string): void;
  /** Forgets those that are over. */
  purge(): void;
}

interface Kept {
  readonly session: Session;
  /** Who they are now: the session says it. */
  visitor: Visitor;
  readonly begunAt: number;
  usedAt: number;
  provedAt: number;
  waitsFor: string | null;
  key?: { readonly pasted: PastedKey; readonly at: number; tries: number };
}

const hashOf = (cookie: string) =>
  createHash("sha256").update(cookie).digest("base64url");

export function createSessions(deps: {
  readonly random: RandomBytes;
  readonly now: () => Date;
  readonly personOf: PersonLookup["personOf"];
  /**
   * Who they are now, asked at each request, where that can change while they
   * are signed in; null when they aren't anyone here any more.
   */
  readonly asNow?:
    | ((visitor: Visitor, personId: string) => Visitor | null)
    | undefined;
}): Sessions {
  /** By the cookie's hash, the oldest first. */
  const kept = new Map<string, Kept>();
  const token = () => deps.random(32).toString("base64url");

  const purge = () => {
    const now = deps.now().getTime();
    for (const [hash, one] of kept) {
      const { begunAt, usedAt, key } = one;
      if (now - begunAt >= LIFE_MS || now - usedAt >= IDLE_MS) {
        kept.delete(hash);
      }
      if (key !== undefined && now - key.at >= KEY_MS) delete one.key;
    }
  };

  const keptOf = (session: Session) => {
    purge();
    return [...kept.values()].find((one) => one.session === session);
  };

  /** Whether the session goes on, its visitor as they are now. */
  const isStill = (one: Kept): boolean => {
    if (deps.asNow === undefined) return true;
    const { session } = one;
    const visitor = deps.asNow(session.visitor, session.personId);
    if (visitor === null) {
      endWhere((other) => other === session);
      return false;
    }
    one.visitor = visitor;
    return true;
  };

  const endWhere = (is: (session: Session) => boolean) => {
    for (const [hash, { session }] of kept) {
      if (is(session)) kept.delete(hash);
    }
  };

  return {
    begin(visitor, provedAt) {
      purge();
      const id = deps.personOf(visitor.who);
      const theirs = [...kept].filter(
        ([, { session }]) => session.personId === id,
      );
      for (const [hash] of theirs.slice(0, -(MAX_PER_PERSON - 1))) {
        kept.delete(hash);
      }
      const cookie = token();
      const now = deps.now().getTime();
      const one: Kept = {
        visitor,
        session: {
          get visitor() {
            return one.visitor;
          },
          personId: id,
          formToken: token(),
        },
        begunAt: now,
        usedAt: now,
        provedAt: provedAt ?? now,
        waitsFor: null,
      };
      kept.set(hashOf(cookie), one);
      return cookie;
    },
    find(cookie) {
      purge();
      const found = kept.get(hashOf(cookie));
      if (found === undefined || !isStill(found)) return null;
      found.usedAt = deps.now().getTime();
      return found.session;
    },
    waitFor(session, requestId) {
      const one = keptOf(session);
      if (one !== undefined) one.waitsFor = requestId;
    },
    waitingFor: (session) => keptOf(session)?.waitsFor ?? null,
    isOn(session) {
      const one = keptOf(session);
      return one !== undefined && isStill(one);
    },
    hasProved(session) {
      const one = keptOf(session);
      return (
        one !== undefined && deps.now().getTime() - one.provedAt < PROVED_MS
      );
    },
    prove(session, at = deps.now().getTime()) {
      const one = keptOf(session);
      if (one !== undefined) one.provedAt = at;
    },
    keepKey(session, pasted) {
      const one = keptOf(session);
      if (one === undefined) return;
      one.key = { pasted, at: deps.now().getTime(), tries: 0 };
    },
    budgetsOf: (session) => keptOf(session)?.key?.pasted.budgets ?? null,
    keyOf: (session) => keptOf(session)?.key?.pasted ?? null,
    takeFromKey(session, syncId) {
      const one = keptOf(session);
      if (one?.key === undefined) return;
      const { pasted } = one.key;
      const budgets = pasted.budgets.filter(
        (budget) => budgetId(budget.syncId) !== budgetId(syncId),
      );
      one.key = { ...one.key, pasted: { ...pasted, budgets } };
    },
    countTry(session) {
      const one = keptOf(session);
      if (one?.key === undefined) return;
      one.key.tries += 1;
      if (one.key.tries >= MAX_TRIES) delete one.key;
    },
    forgetKey(session) {
      const one = keptOf(session);
      if (one !== undefined) delete one.key;
    },
    end: (ended) => endWhere((session) => session === ended),
    endOthersOf: (stays) =>
      endWhere(
        (session) => session !== stays && session.personId === stays.personId,
      ),
    endAllOf: (id) => endWhere((session) => session.personId === id),
    purge,
  };
}

/** Compared so that how long it takes says nothing of where they differ. */
export function isFormTokenOf(session: Session, sent: string): boolean {
  const [ours, theirs] = [session.formToken, sent].map((text) =>
    createHash("sha256").update(text).digest(),
  );
  return (
    ours !== undefined && theirs !== undefined && timingSafeEqual(ours, theirs)
  );
}
