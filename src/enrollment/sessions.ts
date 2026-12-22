// Who is signed in to the page: in memory only (decision 0022). A session
// is found by the hash of its cookie, so nothing here opens one. Plain logic
// over a clock and random bytes.

import { createHash, timingSafeEqual } from "node:crypto";
import type { RandomBytes } from "./key-file.js";
import { personId } from "./people.js";
import type { Visitor } from "./rule.js";

export const IDLE_MS = 15 * 60_000;
export const LIFE_MS = 60 * 60_000;
/** Of one person; the oldest goes first. */
export const MAX_PER_PERSON = 5;

export interface Session {
  readonly visitor: Visitor;
  /** The person's, whether or not they are enrolled; for the log. */
  readonly personId: string;
  /** What a form of this session must bring. */
  readonly formToken: string;
}

export interface Sessions {
  /** Makes one; its cookie's value, which is kept nowhere. */
  begin(visitor: Visitor): string;
  /** The session of a cookie, which this counts as used; null when over. */
  find(cookie: string): Session | null;
  end(session: Session): void;
  /** Ends all of one person's: an admin stopped them. */
  endAllOf(personId: string): void;
  /** Forgets those that are over. */
  purge(): void;
}

interface Kept {
  readonly session: Session;
  readonly begunAt: number;
  usedAt: number;
}

const hashOf = (cookie: string) =>
  createHash("sha256").update(cookie).digest("base64url");

export function createSessions(deps: {
  readonly random: RandomBytes;
  readonly now: () => Date;
}): Sessions {
  /** By the cookie's hash, the oldest first. */
  const kept = new Map<string, Kept>();
  const token = () => deps.random(32).toString("base64url");

  const purge = () => {
    const now = deps.now().getTime();
    for (const [hash, { begunAt, usedAt }] of kept) {
      if (now - begunAt >= LIFE_MS || now - usedAt >= IDLE_MS) {
        kept.delete(hash);
      }
    }
  };

  const endWhere = (is: (session: Session) => boolean) => {
    for (const [hash, { session }] of kept) {
      if (is(session)) kept.delete(hash);
    }
  };

  return {
    begin(visitor) {
      purge();
      const id = personId(visitor.who);
      const theirs = [...kept].filter(
        ([, { session }]) => session.personId === id,
      );
      for (const [hash] of theirs.slice(0, -(MAX_PER_PERSON - 1))) {
        kept.delete(hash);
      }
      const cookie = token();
      const now = deps.now().getTime();
      kept.set(hashOf(cookie), {
        session: { visitor, personId: id, formToken: token() },
        begunAt: now,
        usedAt: now,
      });
      return cookie;
    },
    find(cookie) {
      purge();
      const found = kept.get(hashOf(cookie));
      if (found === undefined) return null;
      found.usedAt = deps.now().getTime();
      return found.session;
    },
    end: (ended) => endWhere((session) => session === ended),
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
