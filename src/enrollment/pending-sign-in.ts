// What is remembered while someone is away signing in, kept in their own
// cookie and not here, sealed (storage/text-seal.ts). Each is used once (RFC
// 9700, section 4.2.4): what is kept here is only which were.

import type { Pending } from "../auth/oidc-sign-in.js";
import type { RandomBytes } from "../storage/key-file.js";
import { createTextSeal } from "../storage/text-seal.js";
import type { Next } from "./sign-in.js";

export const PENDING_MS = 10 * 60_000;

/** How many are remembered as used; past it, the oldest is forgotten. */
const MAX_USED = 10_000;

/** `Goal` is what they went for, and go on to: plain data. */
export interface PendingSeal<Goal = Next> {
  seal(pending: Pending, next: Goal): string;
  /** Null when it isn't one of this run's, is too old, or was taken before. */
  take(text: string): { readonly pending: Pending; readonly next: Goal } | null;
}

export function createPendingSeal<Goal = Next>(deps: {
  readonly random: RandomBytes;
  readonly now: () => Date;
}): PendingSeal<Goal> {
  const sealed = createTextSeal(deps.random);
  /** By `state`, when each was taken, the oldest first. */
  const used = new Map<string, number>();

  const useOnce = (state: string, now: number): boolean => {
    if (used.has(state)) return false;
    for (const [other, at] of used) {
      if (now - at < PENDING_MS && used.size < MAX_USED) break;
      used.delete(other);
    }
    used.set(state, now);
    return true;
  };

  return {
    seal({ state, nonce, verifier }, next) {
      const at = deps.now().getTime();
      return sealed.seal(JSON.stringify([at, state, nonce, verifier, next]));
    },
    take(text) {
      const opened = sealed.open(text);
      if (opened === null) return null;
      // Only this process seals with this key.
      const [at, state, nonce, verifier, next] = JSON.parse(opened) as [
        number,
        string,
        string,
        string,
        Goal,
      ];
      const now = deps.now().getTime();
      const age = now - at;
      if (age < 0 || age >= PENDING_MS || !useOnce(state, now)) return null;
      return { pending: { state, nonce, verifier }, next };
    },
  };
}
