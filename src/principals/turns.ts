// One person's reads take turns: one holds the turn, the rest wait in
// line, in order (decision 0010). Plain logic over timers, tested with
// fake ones.
//
// - Only the waiter at the head of the line is timed, and only against
//   the one holder ahead of it: its timer starts when it reaches the
//   head. So a read times out when the read before it held the turn too
//   long, never because many were ahead of it while each was quick.
// - The line is bounded: a waiter past `maxWaiting` is refused at once
//   (`busy`), so a burst of reads for one person can't grow memory or
//   wait times without end.

import { ActualError } from "../actual/errors.js";

export interface TurnsOptions {
  /** How long the head of the line waits for the holder before giving up. */
  readonly timeoutMs: number;
  /** How many may wait, not counting the holder. */
  readonly maxWaiting: number;
}

export interface Turns {
  /** Resolves with the turn's release once it is this caller's turn. */
  acquire(): Promise<() => void>;
}

interface Waiter {
  readonly grant: (release: () => void) => void;
  readonly refuse: (error: ActualError) => void;
  timer: NodeJS.Timeout | undefined;
}

export function createTurns(options: TurnsOptions): Turns {
  const line: Waiter[] = [];
  let held = false;

  const timeHead = () => {
    const head = line[0];
    if (head === undefined || head.timer !== undefined) return;
    head.timer = setTimeout(() => {
      line.shift();
      head.refuse(
        new ActualError("timeout", {
          reason: "Another read of this budget did not end in time.",
        }),
      );
      timeHead();
    }, options.timeoutMs);
  };

  const releaser = (): (() => void) => {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = line.shift();
      if (next === undefined) {
        held = false;
        return;
      }
      clearTimeout(next.timer);
      next.grant(releaser());
      timeHead();
    };
  };

  return {
    acquire() {
      if (!held) {
        held = true;
        return Promise.resolve(releaser());
      }
      if (line.length >= options.maxWaiting) {
        return Promise.reject(new ActualError("busy"));
      }
      return new Promise((grant, refuse) => {
        line.push({ grant, refuse, timer: undefined });
        timeHead();
      });
    },
  };
}
