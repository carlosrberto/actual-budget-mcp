// Plays moments one after the other, and can stop in the middle of one. It
// knows nothing of the page (demo.js does).

export type State = "waiting" | "playing" | "paused" | "finished";

export interface Player {
  readonly state: () => State;
  /** Starts, goes on after a pause, or starts again after the end. */
  readonly play: () => void;
  readonly pause: () => void;
  /** Goes to the end at once. */
  readonly finish: () => void;
}

/**
 * `lengths` is how long each moment lasts, in milliseconds. `changed` is
 * called with the moment there is now, and the last one stays.
 */
export function createPlayer(
  lengths: readonly number[],
  changed: (moment: number, state: State) => void,
  now: () => number = () => performance.now(),
): Player {
  const last = lengths.length - 1;
  let state: State = "waiting";
  let moment = 0;
  let left = lengths[0] ?? 0;
  let since = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const go = (to: number, next: State) => {
    clearTimeout(timer);
    moment = to;
    state = next;
    left = lengths[to] ?? 0;
    if (state === "playing") wait();
    changed(moment, state);
  };
  const wait = () => {
    since = now();
    timer = setTimeout(
      () => go(moment + 1, moment + 1 >= last ? "finished" : "playing"),
      left,
    );
  };

  return {
    state: () => state,
    play: () => {
      if (state === "playing") return;
      if (state === "finished") return go(0, "playing");
      state = "playing";
      wait();
      changed(moment, state);
    },
    pause: () => {
      if (state !== "playing") return;
      clearTimeout(timer);
      left = Math.max(0, left - (now() - since));
      state = "paused";
      changed(moment, state);
    },
    finish: () => {
      if (state !== "finished") go(last, "finished");
    },
  };
}
