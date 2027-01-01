// The requests of apps that wait for their person, kept in the person's own
// browser and not here (decision 0054). Anyone can cause one, with no sign-in
// and as fast as they like: in this server's memory, a flood of them would
// push out those of the people who are signing in.
//
// They are in one cookie, sealed (enrollment/text-seal.ts), so only the
// browser that brought a request has it, and nobody makes one up. A browser
// has room for a few, as someone may connect two apps in two tabs: the oldest
// goes first. Which were answered is kept here, as only someone who signed in
// answers one.

import type { RandomBytes } from "../enrollment/key-file.js";
import { createTextSeal } from "../enrollment/text-seal.js";
import { createExpiring } from "./expiring.js";
import { REQUEST_S, secondsOf } from "./terms.js";

/**
 * What of a request differs from one to another, once it was checked. The rest
 * is the same for all (authorization-server.ts, `ALWAYS`), and takes no room.
 */
const KEPT = ["client_id", "redirect_uri", "code_challenge", "state"] as const;

export interface WaitingRequest {
  readonly id: string;
  readonly params: Readonly<Record<string, unknown>>;
  readonly expiresAt: number;
}

export interface WaitingRequests {
  /**
   * The browser's cookie with one more in it, from what it has now; null for
   * a request that is too long for a cookie.
   */
  add(cookie: string | null, request: WaitingRequest): string | null;
  /** One that waits in this browser: not answered, and not too old. */
  find(cookie: string | null, id: string): WaitingRequest | null;
  /** Counts it as answered; false when it was before. */
  answer(id: string): boolean;
}

/**
 * Browsers take 4096 bytes for a cookie's name and value together (RFC
 * 6265bis, section 5.6), and drop a longer one without a word.
 */
const MAX_COOKIE = 4000;
/** How many are remembered as answered; past it, the oldest is forgotten. */
const MAX_ANSWERED = 10_000;

export function createWaitingRequests(deps: {
  readonly random: RandomBytes;
  readonly now: () => Date;
}): WaitingRequests {
  const { random, now } = deps;
  const seal = createTextSeal(random);
  const answered = createExpiring<true>({
    lifeS: REQUEST_S,
    max: MAX_ANSWERED,
    now,
  });

  /** Those of a browser that still wait, the newest first. */
  const waitingIn = (cookie: string | null): readonly WaitingRequest[] => {
    const text = cookie === null ? null : seal.open(cookie);
    if (text === null) return [];
    // Only this process seals with this key.
    return (JSON.parse(text) as WaitingRequest[]).filter(
      ({ id, expiresAt }) =>
        expiresAt > secondsOf(now()) && answered.get(id) === undefined,
    );
  };

  return {
    add(cookie, { id, params, expiresAt }) {
      const kept = Object.fromEntries(KEPT.map((name) => [name, params[name]]));
      const all = [{ id, params: kept, expiresAt }, ...waitingIn(cookie)];
      for (let count = all.length; count > 0; count -= 1) {
        const sealed = seal.seal(JSON.stringify(all.slice(0, count)));
        if (sealed.length <= MAX_COOKIE) return sealed;
      }
      return null;
    },
    find: (cookie, id) =>
      waitingIn(cookie).find((request) => request.id === id) ?? null,
    answer(id) {
      if (answered.get(id) !== undefined) return false;
      answered.set(id, true);
      return true;
    },
  };
}
