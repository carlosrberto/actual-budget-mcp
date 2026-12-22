// How much is done at once, and how often for one person (decision 0022).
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
