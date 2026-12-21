// budgetAccess with a fake source: one read at a time, each opened and
// closed, a failed read closing too and not blocking the next.

import { describe, expect, it } from "vitest";
import type { BudgetReader, BudgetSource } from "../actual/index.js";
import { budgetAccess } from "./budget-access.js";

function fakeSource() {
  const events: string[] = [];
  let open = 0;
  let opened = 0;
  const source: BudgetSource = {
    dispose: () => undefined,
    async open() {
      if (open > 0) throw new Error("two readers open at once");
      open += 1;
      opened += 1;
      const id = opened;
      events.push(`open ${id}`);
      return {
        close: async () => {
          open -= 1;
          events.push(`close ${id}`);
        },
      } as unknown as BudgetReader;
    },
  };
  return { source, events };
}

describe("budgetAccess", () => {
  it("lends the tool the reads only, not close", async () => {
    const { source } = fakeSource();
    const keys = await budgetAccess(source).read(async (budget) =>
      Object.keys(budget).sort(),
    );
    expect(keys).toEqual([
      "accountTotals",
      "accounts",
      "format",
      "transactions",
    ]);
  });

  it("runs concurrent reads one after another, each with its own open and close", async () => {
    const { source, events } = fakeSource();
    const access = budgetAccess(source);
    const slow = (label: string) => async () => {
      events.push(`use ${label}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      return label;
    };
    const results = await Promise.all([
      access.read(slow("a")),
      access.read(slow("b")),
    ]);
    expect(results).toEqual(["a", "b"]);
    expect(events).toEqual([
      "open 1",
      "use a",
      "close 1",
      "open 2",
      "use b",
      "close 2",
    ]);
  });

  it("closes after a failed read, passes the failure on, and serves the next", async () => {
    const { source, events } = fakeSource();
    const access = budgetAccess(source);
    const failed = access.read(async () => {
      throw new Error("read failed");
    });
    const next = access.read(async () => "ok");
    await expect(failed).rejects.toThrow("read failed");
    await expect(next).resolves.toBe("ok");
    expect(events).toEqual(["open 1", "close 1", "open 2", "close 2"]);
  });

  it("passes on a failed open, and serves the next", async () => {
    let calls = 0;
    const source: BudgetSource = {
      dispose: () => undefined,
      async open() {
        calls += 1;
        if (calls === 1) throw new Error("open failed");
        return { close: async () => undefined } as unknown as BudgetReader;
      },
    };
    const access = budgetAccess(source);
    await expect(access.read(async () => "x")).rejects.toThrow("open failed");
    await expect(access.read(async () => "y")).resolves.toBe("y");
  });
});
