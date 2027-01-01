// The line before work that only so much is done of at once.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLine } from "./limits.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Work that ends when the test says so. */
function held() {
  let end = () => {};
  const until = new Promise<void>((resolve) => {
    end = resolve;
  });
  return { work: () => until, end };
}

describe("a line", () => {
  it("runs those who wait in their order, as places come free", async () => {
    const line = createLine({ atOnce: 1, waiting: 2, waitMs: 1000 });
    const first = held();
    const second = held();
    const ran: string[] = [];
    const one = line.run(first.work);
    const two = line.run(() => {
      ran.push("two");
      return second.work();
    });
    const three = line.run(async () => {
      ran.push("three");
      return null;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(ran).toEqual([]);
    first.end();
    await one;
    await vi.advanceTimersByTimeAsync(0);
    expect(ran).toEqual(["two"]);
    second.end();
    expect(await two).toEqual({ done: undefined });
    // What the work gives may be null: it isn't a refusal.
    expect(await three).toEqual({ done: null });
  });

  it("refuses at once when it is full, and runs nothing", async () => {
    const line = createLine({ atOnce: 1, waiting: 1, waitMs: 1000 });
    const first = held();
    const one = line.run(first.work);
    const two = line.run(async () => "two");
    const work = vi.fn(async () => "three");
    expect(await line.run(work)).toBeNull();
    expect(work).not.toHaveBeenCalled();
    first.end();
    await one;
    expect(await two).toEqual({ done: "two" });
  });

  it("refuses whoever waited too long, and their place in it is free", async () => {
    const line = createLine({ atOnce: 1, waiting: 1, waitMs: 1000 });
    const first = held();
    const one = line.run(first.work);
    const late = line.run(async () => "late");
    await vi.advanceTimersByTimeAsync(1000);
    expect(await late).toBeNull();
    const next = line.run(async () => "next");
    first.end();
    await one;
    expect(await next).toEqual({ done: "next" });
    expect(await line.run(async () => "after")).toEqual({ done: "after" });
  });

  it("goes on after work that failed", async () => {
    const line = createLine({ atOnce: 1, waiting: 1, waitMs: 1000 });
    const failing = line.run(async () => {
      throw new Error("made up");
    });
    const next = line.run(async () => "next");
    await expect(failing).rejects.toThrow("made up");
    expect(await next).toEqual({ done: "next" });
  });
});
