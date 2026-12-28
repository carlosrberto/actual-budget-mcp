// Which of a person's budgets each request key was used in, so that a call
// repeated with the same key and another budget is refused (decision 0036).
// The ids of what a call adds are made from its key alone, and each budget
// is a file of its own: nothing in one says that the key was used in
// another. So this process remembers it.
//
// A key counts as used from the moment a call begins, as two may come at
// once, and is forgotten only if every call with it failed before anything
// could be saved. Only a hash of it is kept, in memory, and nothing is
// logged. A restart forgets them all.

import { createHash } from "node:crypto";
import { ToolFailure } from "./types.js";

/** How many keys are remembered per person, about 200 bytes each. */
const MAX_KEYS = 10_000;

/** One person's keys. */
export interface UsedKeys {
  /** Runs a call with this key in this budget, or refuses it. */
  use<T>(key: string, budgetId: string, run: () => Promise<T>): Promise<T>;
}

interface Use {
  readonly budgetId: string;
  /** The calls under way with it. */
  running: number;
  /** Whether something was, or may have been, saved with it. */
  saved: boolean;
}

/**
 * Whether a call that failed so may have saved something. A change cut
 * short, or a failure after one, is `write-unconfirmed` (define-change.ts):
 * any other refusal comes before it. What nobody foresaw is taken as saved.
 */
function maybeSaved(thrown: unknown): boolean {
  return (
    !(thrown instanceof ToolFailure) ||
    thrown.code === "write-unconfirmed" ||
    thrown.code === "internal-error"
  );
}

export function createUsedKeys(max = MAX_KEYS): UsedKeys {
  /** By the key's hash, the oldest first. */
  const uses = new Map<string, Use>();
  /** Never one whose call is under way: that one may still save. */
  const forgetOldest = () => {
    for (const [hash, { running }] of uses) {
      if (running > 0) continue;
      uses.delete(hash);
      return;
    }
  };
  return {
    async use(key, budgetId, run) {
      const hash = createHash("sha256").update(key).digest("base64url");
      const use = uses.get(hash) ?? { budgetId, running: 0, saved: false };
      if (use.budgetId !== budgetId) {
        throw new ToolFailure(
          "request-key-used",
          "This request key was used in another of the person's budgets: nothing was changed in this one. To repeat that call, name the same budget as then. To add one here too, if the person asks for it, use a new key.",
        );
      }
      uses.set(hash, use);
      use.running += 1;
      if (uses.size > max) forgetOldest();
      try {
        const answer = await run();
        use.saved = true;
        return answer;
      } catch (thrown) {
        if (maybeSaved(thrown)) use.saved = true;
        throw thrown;
      } finally {
        use.running -= 1;
        if (!use.saved && use.running === 0) uses.delete(hash);
      }
    },
  };
}
