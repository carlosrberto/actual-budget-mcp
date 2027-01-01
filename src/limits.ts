// How much is done at once, and how often for one id (decision 0022).
// None is by network address: behind a proxy they are all the proxy's.

/** Runs up to `max` things at once, and refuses another. */
export interface Gate {
  /** Null, and nothing runs, when it is full. */
  run<T>(work: () => Promise<T>): Promise<T> | null;
}

export function createGate(max: number): Gate {
  let running = 0;
  return {
    run(work) {
      if (running >= max) return null;
      running += 1;
      return work().finally(() => {
        running -= 1;
      });
    },
  };
}

/** So many in a while for each person, by id. */
export interface Quota {
  /** Counts one more; false, and it isn't counted, when that is too many. */
  take(id: string): boolean;
}

export function createQuota(
  max: number,
  windowMs: number,
  now: () => Date,
): Quota {
  /** When each person's were, the oldest first. */
  const taken = new Map<string, readonly number[]>();
  return {
    take(id) {
      const at = now().getTime();
      // Everyone's, so that nobody is remembered for longer than it matters.
      for (const [other, times] of taken) {
        const recent = times.filter((time) => at - time < windowMs);
        if (recent.length === 0) taken.delete(other);
        else taken.set(other, recent);
      }
      const theirs = taken.get(id) ?? [];
      if (theirs.length >= max) return false;
      taken.set(id, [...theirs, at]);
      return true;
    },
  };
}
