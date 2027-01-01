import { describe, expect, it } from "vitest";
import { createHeldWrites } from "./held-writes.js";

/** A database that only says when a transaction began and how it ended. */
function setup() {
  const done: string[] = [];
  const held = createHeldWrites({
    transaction(work) {
      done.push("begin");
      try {
        const result = work();
        done.push("commit");
        return result;
      } catch (thrown) {
        done.push("rollback");
        throw thrown;
      }
    },
  });
  const write = (name: string) =>
    held.write({
      change: () => done.push(name),
      after: () => done.push(`${name} kept`),
    });
  return { done, held, write };
}

describe("held writes", () => {
  it("are made together when they are kept, and only then", async () => {
    const t = setup();
    await t.held.hold(async ({ keep }) => {
      t.write("a");
      await Promise.resolve();
      t.write("b");
      expect(t.done).toEqual([]);
      keep();
    });
    expect(t.done).toEqual(["begin", "a", "b", "commit", "a kept", "b kept"]);
  });

  it("are none of them made when one fails, and what was done is undone", async () => {
    const t = setup();
    await t.held.hold(async ({ keep }) => {
      t.held.onDrop(() => t.done.push("undone first"));
      t.held.onDrop(() => t.done.push("undone second"));
      t.write("a");
      t.held.write({
        change() {
          throw new Error("full");
        },
      });
      expect(keep).toThrow("full");
    });
    expect(t.done).toEqual([
      "begin",
      "a",
      "rollback",
      "undone second",
      "undone first",
    ]);
  });

  it("are forgotten when they are dropped", async () => {
    const t = setup();
    await t.held.hold(async ({ keep, drop }) => {
      t.write("a");
      t.held.onDrop(() => t.done.push("undone"));
      drop();
      keep();
    });
    expect(t.done).toEqual(["undone"]);
  });

  it("undo nothing once they are kept", async () => {
    const t = setup();
    await t.held.hold(async ({ keep, drop }) => {
      t.held.onDrop(() => t.done.push("undone"));
      keep();
      drop();
    });
    expect(t.done).toEqual([]);
  });

  it("are each request's own, when two run at once", async () => {
    const t = setup();
    const request = (name: string, isKept: boolean) =>
      t.held.hold(async ({ keep, drop }) => {
        await Promise.resolve();
        t.write(name);
        await Promise.resolve();
        if (isKept) keep();
        else drop();
      });
    await Promise.all([request("a", false), request("b", true)]);
    expect(t.done).toEqual(["begin", "b", "commit", "b kept"]);
  });

  it("are made at once outside any request", () => {
    const t = setup();
    expect(t.held.isHolding()).toBe(false);
    t.write("a");
    expect(t.done).toEqual(["begin", "a", "commit", "a kept"]);
  });
});
