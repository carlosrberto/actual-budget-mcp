// What a test file starts in a hook, stopped whatever becomes of the
// hook. Two things make that more than a line in `afterAll`:
//
// - A hook that times out isn't stopped: what it was starting goes on
//   starting, and no variable has it yet. So this keeps the promise, and
//   waits for it before stopping what it gave.
// - Testcontainers' reaper can't be counted on. One is shared by all that
//   uses Testcontainers on the machine (11.14.0, build/reaper/reaper.js,
//   `useExistingReaper`: the same session), and it removes nothing while
//   any of it is still connected.

interface Stoppable {
  stop(): Promise<unknown>;
}

export interface Cleanup {
  /** Keeps what is being started, and gives it back. */
  add<T extends Stoppable>(starting: Promise<T>): Promise<T>;
  /** Stops all of it, the last first; rejects at the end if any didn't stop. */
  stop(): Promise<void>;
}

export function createCleanup(): Cleanup {
  const kept: Promise<Stoppable>[] = [];
  return {
    add(starting) {
      kept.push(starting);
      return starting;
    },
    async stop() {
      const failures: unknown[] = [];
      // Until none is left: a hook still going may add one meanwhile.
      for (let next = kept.pop(); next !== undefined; next = kept.pop()) {
        // One that didn't start has nothing to stop, and failed its hook.
        const started = await next.catch(() => undefined);
        await started?.stop().catch((thrown) => failures.push(thrown));
      }
      if (failures.length > 0) {
        throw new AggregateError(failures, "Not everything was stopped");
      }
    },
  };
}
