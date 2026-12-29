import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlayer } from "./player.ts";

describe("createPlayer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const start = () => {
    const seen: string[] = [];
    const player = createPlayer(
      [100, 200, 300],
      (moment, state) => seen.push(`${moment} ${state}`),
      () => Date.now(),
    );
    return { player, seen };
  };

  it("does nothing until it is played, then ends on the last moment", () => {
    const { player, seen } = start();
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual([]);
    player.play();
    vi.advanceTimersByTime(299);
    expect(seen).toEqual(["0 playing", "1 playing"]);
    vi.advanceTimersByTime(1);
    expect(seen.at(-1)).toBe("2 finished");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("goes on after a pause with what was left of the moment", () => {
    const { player, seen } = start();
    player.play();
    vi.advanceTimersByTime(60);
    player.pause();
    vi.advanceTimersByTime(1000);
    expect(seen.at(-1)).toBe("0 paused");
    player.play();
    vi.advanceTimersByTime(39);
    expect(seen.at(-1)).toBe("0 playing");
    vi.advanceTimersByTime(1);
    expect(seen.at(-1)).toBe("1 playing");
  });

  it("goes to the end at once, from any state", () => {
    const { player, seen } = start();
    player.play();
    player.finish();
    vi.advanceTimersByTime(1000);
    expect(seen).toEqual(["0 playing", "2 finished"]);
  });

  it("plays again from the start", () => {
    const { player, seen } = start();
    player.finish();
    player.play();
    expect(seen.at(-1)).toBe("0 playing");
    vi.advanceTimersByTime(300);
    expect(player.state()).toBe("finished");
  });
});
