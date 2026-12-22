// budgetAccess with a fake source: each read opened and closed, a failed
// read closing too. Taking turns is the source's (worker-source.test.ts).

import { describe, expect, it } from "vitest";
import type { BudgetReader, BudgetSource } from "../actual/index.js";
import { fakeEditor, fakeReader } from "../testing/fake-reader.js";
import { budgetAccess, editAccess } from "./budget-access.js";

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
    const { close: _, ...reads } = fakeReader();
    expect(keys).toEqual(Object.keys(reads).sort());
  });

  it("opens and closes once per read", async () => {
    const { source, events } = fakeSource();
    const access = budgetAccess(source);
    expect(await access.read(async () => "a")).toBe("a");
    expect(await access.read(async () => "b")).toBe("b");
    expect(events).toEqual(["open 1", "close 1", "open 2", "close 2"]);
  });

  it("closes after a failed read, passes the failure on, and serves the next", async () => {
    const { source, events } = fakeSource();
    const access = budgetAccess(source);
    const failed = access.read(async () => {
      throw new Error("read failed");
    });
    await expect(failed).rejects.toThrow("read failed");
    await expect(access.read(async () => "ok")).resolves.toBe("ok");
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

describe("editAccess", () => {
  it("lends the reads and the changes, not close, and closes whatever happens", async () => {
    let closed = 0;
    const editor = fakeEditor({
      close: async () => {
        closed += 1;
      },
    });
    const access = editAccess({
      open: () => Promise.reject(new Error("opened for reading")),
      openToEdit: async () => editor,
      dispose: () => undefined,
    });
    const { close: _, ...lent } = editor;
    expect(
      await access.edit(async (budget) => Object.keys(budget).sort()),
    ).toEqual(Object.keys(lent).sort());
    await expect(
      access.edit(() => Promise.reject(new Error("failed"))),
    ).rejects.toThrow("failed");
    expect(closed).toBe(2);
  });
});
