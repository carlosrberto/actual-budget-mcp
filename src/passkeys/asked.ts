// What a browser was asked to answer with a passkey: a challenge, and what it
// is for. Anyone can have a page ask, signed in or not, so nothing of it is
// kept here: it goes in the page's own form, sealed (storage/text-seal.ts), and
// comes back with the answer.
//
// - It is good in the browser it was made in alone: the seal has a hash of a
//   cookie of that browser's. Otherwise someone could have another person's
//   browser send an answer of their own, and sign them in to an account that
//   isn't theirs, where they would paste their Actual key.
// - It is good for 10 minutes, and once. After that, for a day, it still says
//   what it was for, so that the page can ask anew for the same.
//
// Once: a challenge is counted as used when an answer to it was found good, and
// not before. So only whoever has a passkey here takes room for it, and a
// stranger's rubbish takes none; an answer that isn't good doesn't get better
// by being sent again. Each is forgotten when the challenge is too old anyway,
// and there are 10,000 at most: past that the oldest goes, which would take
// one person's passkey used 10,000 times in 10 minutes.

import { createHash, timingSafeEqual } from "node:crypto";
import type { RandomBytes } from "../storage/key-file.js";
import { createTextSeal } from "../storage/text-seal.js";

export const ASKED_MS = 10 * 60_000;
/** How long what it was for is still told: as long as any link is good. */
export const REMEMBERED_MS = 24 * 60 * 60_000;
const MAX_USED = 10_000;
/** As the specification asks: 16 bytes at least (WebAuthn Level 3, 13.4.3). */
const CHALLENGE_BYTES = 32;

export interface Question {
  readonly challenge: string;
  /** For the page's form. */
  readonly sealed: string;
  /** For the browser's cookie: the one it has, or a new one. */
  readonly browser: string;
}

/** What comes back; `challenge` is null for one that is used or too old. */
export interface Reopened<Purpose> {
  readonly challenge: string | null;
  readonly purpose: Purpose;
}

/** `Purpose` is plain data: what the answer is for, and nothing secret. */
export interface Asked<Purpose> {
  /** `browser` is what the browser's cookie has; null for none. */
  ask(purpose: Purpose, browser: string | null): Question;
  /** Null when it isn't this run's or this browser's, or is of another day. */
  open(sealed: string, browser: string | null): Reopened<Purpose> | null;
  /** Counts it as used, once an answer was good; false when it was before. */
  use(challenge: string): boolean;
}

const BROWSER = /^[\w-]{43}$/;

const digest = (text: string) => createHash("sha256").update(text).digest();

export function createAsked<Purpose>(deps: {
  readonly random: RandomBytes;
  readonly now: () => Date;
}): Asked<Purpose> {
  const { random, now } = deps;
  const seal = createTextSeal(random);
  /** By challenge, when each was used, the oldest first. */
  const used = new Map<string, number>();
  const token = () => random(CHALLENGE_BYTES).toString("base64url");

  return {
    ask(purpose, known) {
      const browser = known !== null && BROWSER.test(known) ? known : token();
      const challenge = token();
      const at = now().getTime();
      const bound = digest(browser).toString("base64url");
      return {
        challenge,
        browser,
        sealed: seal.seal(JSON.stringify([at, bound, challenge, purpose])),
      };
    },

    open(sealed, browser) {
      const text = browser === null ? null : seal.open(sealed);
      if (text === null || browser === null) return null;
      // Only this process seals with this key.
      const [at, bound, challenge, purpose] = JSON.parse(text) as [
        number,
        string,
        string,
        Purpose,
      ];
      const age = now().getTime() - at;
      const isTheirs = timingSafeEqual(
        digest(browser),
        Buffer.from(bound, "base64url"),
      );
      if (!isTheirs || age < 0 || age >= REMEMBERED_MS) return null;
      const isGood = age < ASKED_MS && !used.has(challenge);
      return { challenge: isGood ? challenge : null, purpose };
    },

    use(challenge) {
      if (used.has(challenge)) return false;
      const at = now().getTime();
      for (const [other, usedAt] of used) {
        // Older than any challenge that could still be answered.
        if (at - usedAt < ASKED_MS && used.size < MAX_USED) break;
        used.delete(other);
      }
      used.set(challenge, at);
      return true;
    },
  };
}
