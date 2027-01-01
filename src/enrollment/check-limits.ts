// How many of the keys that people paste are checked at once, and how often
// for one person (decision 0022).

import type { Quota } from "../limits.js";

export type LimitCode =
  /** This person had as many keys checked as they may for now. */
  | "too-many-keys"
  /** Something of theirs is being checked already. */
  | "check-under-way"
  /** The server is checking as much as it does at once. */
  | "too-many-checks";

export interface CheckLimits {
  /** Runs `work`, or says what is in its way. A key pasted is `counted`. */
  run<T>(
    personId: string,
    counted: boolean,
    work: () => Promise<T>,
  ): Promise<T> | LimitCode;
}

export function createCheckLimits(deps: {
  readonly atOnce: number;
  readonly keys: Quota;
}): CheckLimits {
  /** One each, so this is also how many run. */
  const underWay = new Set<string>();
  return {
    run(personId, counted, work) {
      if (underWay.has(personId)) return "check-under-way";
      if (underWay.size >= deps.atOnce) return "too-many-checks";
      // Last, as it counts one that will run.
      if (counted && !deps.keys.take(personId)) return "too-many-keys";
      underWay.add(personId);
      return work().finally(() => underWay.delete(personId));
    },
  };
}
