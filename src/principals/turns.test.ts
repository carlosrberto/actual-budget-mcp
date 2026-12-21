// Turns with fake timers: in order; only the head of the line is timed,
// against the holder ahead of it; a full line refuses at once.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTurns } from "./turns.js";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const outcome = <T>(promise: Promise<T>) => {
  const seen: { value?: T; error?: unknown; done: boolean } = { done: false };
  promise.then(
    (value) => Object.assign(seen, { value, done: true }),
    (error) => Object.assign(seen, { error, done: true }),
  );
  return seen;
};

describe("turns", () => {
  it("gives the turn at once when free, then in order", async () => {
    const turns = createTurns({ timeoutMs: 1000, maxWaiting: 8 });
    const order: number[] = [];
    const [a, b, c] = [1, 2, 3].map((n) =>
      turns.acquire().then((release) => {
        order.push(n);
        return release;
      }),
    ) as [Promise<() => void>, Promise<() => void>, Promise<() => void>];
    (await a)();
    (await b)();
    (await c)();
    expect(order).toEqual([1, 2, 3]);
  });

  it("doesn't time a waiter out while each read ahead of it is quick", async () => {
    const turns = createTurns({ timeoutMs: 1000, maxWaiting: 8 });
    const first = await turns.acquire();
    const second = turns.acquire();
    const third = outcome(turns.acquire());
    // Each holds the turn 700 ms: 1400 ms in all before the third's.
    await vi.advanceTimersByTimeAsync(700);
    first();
    await vi.advanceTimersByTimeAsync(700);
    (await second)();
    await vi.advanceTimersByTimeAsync(0);
    expect(third.done).toBe(true);
    expect(third.error).toBeUndefined();
  });

  it("times the head out when the holder keeps the turn too long, and times the next afresh", async () => {
    const turns = createTurns({ timeoutMs: 1000, maxWaiting: 8 });
    const holder = await turns.acquire();
    const second = outcome(turns.acquire());
    const third = outcome(turns.acquire());
    await vi.advanceTimersByTimeAsync(1000);
    expect(second.error).toMatchObject({ code: "timeout" });
    expect(third.done).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    holder();
    await vi.advanceTimersByTimeAsync(0);
    expect(third.done).toBe(true);
    expect(third.error).toBeUndefined();
  });

  it("times each waiter out in turn while the holder stays stuck", async () => {
    const turns = createTurns({ timeoutMs: 1000, maxWaiting: 8 });
    await turns.acquire();
    const second = outcome(turns.acquire());
    const third = outcome(turns.acquire());
    await vi.advanceTimersByTimeAsync(1000);
    expect(second.error).toMatchObject({ code: "timeout" });
    await vi.advanceTimersByTimeAsync(990);
    expect(third.done).toBe(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(third.error).toMatchObject({ code: "timeout" });
  });

  it("refuses one past the line's limit at once, and serves the rest", async () => {
    const turns = createTurns({ timeoutMs: 1000, maxWaiting: 2 });
    const holder = await turns.acquire();
    const a = outcome(turns.acquire());
    const b = outcome(turns.acquire());
    const c = outcome(turns.acquire());
    await vi.advanceTimersByTimeAsync(0);
    expect(c.error).toMatchObject({ code: "busy" });
    holder();
    await vi.advanceTimersByTimeAsync(0);
    expect(a.done && a.error === undefined).toBe(true);
    expect(b.done).toBe(false);
  });

  it("releases once, however often a release is called", async () => {
    const turns = createTurns({ timeoutMs: 1000, maxWaiting: 8 });
    const holder = await turns.acquire();
    const a = outcome(turns.acquire());
    const b = outcome(turns.acquire());
    holder();
    holder();
    await vi.advanceTimersByTimeAsync(0);
    expect(a.done).toBe(true);
    expect(b.done).toBe(false);
  });

  it("is free again once the last holder releases", async () => {
    const turns = createTurns({ timeoutMs: 1000, maxWaiting: 0 });
    (await turns.acquire())();
    await expect(turns.acquire()).resolves.toBeTypeOf("function");
  });
});
