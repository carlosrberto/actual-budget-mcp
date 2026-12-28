// The pool: one source per budget of a person and stamp, made on first use
// and kept; whoever the directory doesn't give gets none, and loses the one
// they had; a source replaced is stopped once, and the next one waits for
// its workers to be gone.

import { describe, expect, it } from "vitest";
import {
  type FakeList,
  fakeList,
  fakePerson,
  fakePersonWith,
  found,
} from "../testing/fake-people.js";
import type { PersonBudget } from "./directory.js";
import { createPrincipalPool, type PoolAnswer } from "./pool.js";
import type { WorkerSource } from "./worker-source.js";

interface Made {
  readonly of: string;
  readonly budget: PersonBudget;
  readonly source: WorkerSource;
  readonly after: Promise<void> | undefined;
  stops: number;
  disposed: number;
  /** Its workers are gone: until then, its stop waits. */
  end(): void;
}

function setup(people: FakeList) {
  const made: Made[] = [];
  const pool = createPrincipalPool(people, (of) => (budget, after) => {
    let end: () => void = () => undefined;
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    const one: Made = {
      of,
      budget,
      after,
      stops: 0,
      disposed: 0,
      end,
      source: {
        open: () => Promise.reject(new Error("not opened here")),
        openToEdit: () => Promise.reject(new Error("not opened here")),
        dispose: () => {
          one.disposed += 1;
        },
        stop: () => {
          one.stops += 1;
          return ended;
        },
      },
    };
    made.push(one);
    return one.source;
  });
  return { pool, made };
}

const two = () =>
  fakeList({
    "user-a": found(fakePerson("user-a")),
    "user-b": found(fakePerson("user-b", { writes: true })),
  });

const sourceOf = (answer: PoolAnswer) => {
  if (!answer.ok) throw new Error("refused");
  const [only, ...others] = answer.budgets;
  if (only === undefined || others.length > 0) throw new Error("not one");
  return only.source;
};

/** Whether a promise has settled once everything ready has run. */
async function settled(promise: Promise<unknown> | undefined) {
  let done = false;
  promise?.then(() => {
    done = true;
  });
  await new Promise(setImmediate);
  return done;
}

describe("the principal pool", () => {
  it("makes each person's own source on first use, and keeps it", () => {
    const { pool, made } = setup(two());
    expect(made).toEqual([]);
    const userA = sourceOf(pool.sourcesFor("user-a"));
    const userB = sourceOf(pool.sourcesFor("user-b"));
    expect(sourceOf(pool.sourcesFor("user-a"))).toBe(userA);
    expect(userB).not.toBe(userA);
    expect(made.map(({ of }) => of)).toEqual(["user-a", "user-b"]);
    expect(made.map(({ after }) => after)).toEqual([undefined, undefined]);
    expect(pool.sourcesFor("user-b")).toMatchObject({
      person: { id: "user-b" },
      budgets: [{ budget: { writes: true } }],
    });
  });

  it.each([
    [{ kind: "none" }, { reason: "unknown" }],
    [{ kind: "several" }, { reason: "ambiguous" }],
    [
      { kind: "refused", code: "person-disabled" },
      { reason: "refused", code: "person-disabled" },
    ],
    [
      { kind: "unavailable", code: "list-unreadable" },
      { reason: "unavailable", code: "list-unreadable" },
    ],
  ] as const)("makes nothing for %j", (answer, refusal) => {
    const { pool, made } = setup(fakeList({ "user-a": answer }));
    expect(pool.sourcesFor("user-a")).toEqual({ ok: false, ...refusal });
    expect(made).toEqual([]);
  });

  it("makes another for a new stamp, and stops the old one once", async () => {
    const people = two();
    const { pool, made } = setup(people);
    const old = sourceOf(pool.sourcesFor("user-a"));
    const other = sourceOf(pool.sourcesFor("user-b"));
    people.answers.set("user-a", found(fakePerson("user-a", { stamp: "1" })));
    const next = sourceOf(pool.sourcesFor("user-a"));
    expect(next).not.toBe(old);
    expect(sourceOf(pool.sourcesFor("user-a"))).toBe(next);
    expect(sourceOf(pool.sourcesFor("user-b"))).toBe(other);
    expect(made.map(({ stops }) => stops)).toEqual([1, 0, 0]);
    // The next one waits for the old one's workers, however long they take.
    expect(await settled(made[2]?.after)).toBe(false);
    made[0]?.end();
    expect(await settled(made[2]?.after)).toBe(true);
  });

  it("waits for every source before, not only the last", async () => {
    const people = two();
    const { pool, made } = setup(people);
    for (const stamp of ["1", "2", "3"]) {
      people.answers.set("user-a", found(fakePerson("user-a", { stamp })));
      pool.sourcesFor("user-a");
    }
    made[1]?.end();
    expect(await settled(made[2]?.after)).toBe(false);
    made[0]?.end();
    expect(await settled(made[2]?.after)).toBe(true);
  });

  it.each([
    { kind: "none" },
    { kind: "several" },
    { kind: "refused", code: "person-disabled" },
  ] as const)("stops the source of someone who is now %j", (answer) => {
    const people = two();
    const { pool, made } = setup(people);
    pool.sourcesFor("user-a");
    people.answers.set("user-a", answer);
    expect(pool.sourcesFor("user-a").ok).toBe(false);
    expect(pool.sourcesFor("user-a").ok).toBe(false);
    expect(made.map(({ stops }) => stops)).toEqual([1]);
  });

  it("keeps the source of someone it can't tell about now", () => {
    const people = two();
    const { pool, made } = setup(people);
    const source = sourceOf(pool.sourcesFor("user-a"));
    people.answers.set("user-a", { kind: "unavailable", code: "x" });
    expect(pool.sourcesFor("user-a").ok).toBe(false);
    people.answers.set("user-a", found(fakePerson("user-a")));
    expect(sourceOf(pool.sourcesFor("user-a"))).toBe(source);
    expect(made[0]?.stops).toBe(0);
  });

  it("drops one person's, and says when its workers are gone", async () => {
    const { pool, made } = setup(two());
    pool.sourcesFor("user-a");
    pool.sourcesFor("user-b");
    const dropped = pool.drop("user-a");
    const again = pool.drop("user-a");
    expect(made.map(({ stops }) => stops)).toEqual([1, 0]);
    expect(await settled(dropped)).toBe(false);
    expect(await settled(again)).toBe(false);
    made[0]?.end();
    expect(await settled(dropped)).toBe(true);
    expect(await settled(again)).toBe(true);
    // Nothing is left to wait for, or to drop.
    expect(await settled(pool.drop("user-a"))).toBe(true);
    pool.sourcesFor("user-a");
    expect(made[2]?.after).toBeUndefined();
  });

  it("stops every source it made, those being replaced included", async () => {
    const people = two();
    const { pool, made } = setup(people);
    pool.sourcesFor("user-a");
    pool.sourcesFor("user-b");
    people.answers.set("user-a", found(fakePerson("user-a", { stamp: "1" })));
    pool.sourcesFor("user-a");
    const stopped = pool.stop();
    expect(made.map(({ stops }) => stops)).toEqual([1, 1, 1]);
    made[1]?.end();
    made[2]?.end();
    expect(await settled(stopped)).toBe(false);
    made[0]?.end();
    expect(await settled(stopped)).toBe(true);
  });

  it("gives a source that opens nothing to a request after the stop", async () => {
    const { pool, made } = setup(two());
    await pool.stop();
    expect(pool.sourcesFor("user-a").ok).toBe(true);
    expect(made[0]?.disposed).toBe(1);
  });
});

describe("someone with several budgets", () => {
  const HOME = { id: "b-home" };
  const SHOP = { id: "b-shop" };

  /** A pool serving user A with both, and what to change them to. */
  function withBudgets() {
    const people = two();
    const now = (list: Parameters<typeof fakePersonWith>[1]) =>
      people.answers.set("user-a", found(fakePersonWith("user-a", list)));
    now([HOME, SHOP]);
    const { pool, made } = setup(people);
    const ask = () => {
      const answer = pool.sourcesFor("user-a");
      if (!answer.ok) throw new Error("refused");
      return answer.budgets;
    };
    return { pool, made, now, ask, people };
  }

  it("has a source for each, and one list of them until one changes", () => {
    const { made, ask, now } = withBudgets();
    const first = ask();
    expect(first.map(({ budget }) => budget.id)).toEqual(["b-home", "b-shop"]);
    expect(first[0]?.source).toBe(made[0]?.source);
    expect(first[1]?.source).toBe(made[1]?.source);
    now([HOME, SHOP]);
    expect(ask()).toBe(first);
    expect(made).toHaveLength(2);
  });

  it("stops the one taken away, and not the other's work", async () => {
    const { made, ask, now } = withBudgets();
    const [home] = ask();
    now([HOME]);
    const after = ask();
    expect(after).toHaveLength(1);
    expect(after[0]?.source).toBe(home?.source);
    expect(made.map(({ stops }) => stops)).toEqual([0, 1]);
    // One that comes back waits for the workers it had.
    now([HOME, SHOP]);
    expect(ask()[1]?.source).toBe(made[2]?.source);
    expect(await settled(made[2]?.after)).toBe(false);
    made[1]?.end();
    expect(await settled(made[2]?.after)).toBe(true);
  });

  it.each([
    ["stamp", { stamp: "1" }],
    ["writes", { writes: true }],
  ])("makes another only for the one with another %s", (_, change) => {
    const { made, ask, now } = withBudgets();
    ask();
    now([HOME, { ...SHOP, ...change }]);
    ask();
    expect(made.map(({ budget, stops }) => [budget.id, stops])).toEqual([
      ["b-home", 0],
      ["b-shop", 1],
      ["b-shop", 0],
    ]);
  });

  it("gives another list for a new name, over the same sources", () => {
    const { made, ask, now } = withBudgets();
    const before = ask();
    now([HOME, { ...SHOP, name: "Renamed" }]);
    const after = ask();
    expect(after).not.toBe(before);
    expect(after.map(({ budget }) => budget.name)).toContain("Renamed");
    expect(after.map(({ source }) => source)).toEqual(
      before.map(({ source }) => source),
    );
    expect(made).toHaveLength(2);
  });

  it("refreshes at once: stops the one taken away, waits for it, keeps the other", async () => {
    const { pool, made, ask, now } = withBudgets();
    const [home] = ask();
    now([HOME]);
    const refreshing = pool.refresh("user-a");
    expect(made.map(({ stops }) => stops)).toEqual([0, 1]);
    expect(await settled(refreshing)).toBe(false);
    made[1]?.end();
    expect(await settled(refreshing)).toBe(true);
    expect(ask().map(({ source }) => source)).toEqual([home?.source]);
    expect(made).toHaveLength(2);
  });

  it("refreshes nobody it has no source for, and makes none", async () => {
    const { pool, made } = withBudgets();
    expect(await settled(pool.refresh("user-a"))).toBe(true);
    expect(await settled(pool.refresh("user-b"))).toBe(true);
    expect(made).toHaveLength(0);
  });

  it("refreshes someone the directory no longer gives by stopping them", async () => {
    const { pool, made, ask, people } = withBudgets();
    ask();
    people.answers.delete("user-a");
    const refreshing = pool.refresh("user-a");
    expect(made.map(({ stops }) => stops)).toEqual([1, 1]);
    for (const one of made) one.end();
    expect(await settled(refreshing)).toBe(true);
  });

  it("asks once per person for what makes all their sources", () => {
    const people = two();
    people.answers.set("user-a", found(fakePersonWith("user-a", [HOME, SHOP])));
    const asked: string[] = [];
    const pool = createPrincipalPool(people, (id) => {
      asked.push(id);
      const { stop, dispose } = { stop: async () => {}, dispose: () => {} };
      const open = () => Promise.reject(new Error("not opened here"));
      return () => ({ open, openToEdit: open, stop, dispose });
    });
    pool.sourcesFor("user-a");
    pool.sourcesFor("user-b");
    people.answers.set("user-a", found(fakePersonWith("user-a", [HOME])));
    pool.sourcesFor("user-a");
    expect(asked).toEqual(["user-a", "user-b"]);
  });

  it.each([
    ["none", []],
    ["one twice", [HOME, HOME]],
    ["two of one name", [HOME, { ...SHOP, name: "B-HOME of user-a" }]],
    ["one without a name", [HOME, { ...SHOP, name: null }]],
  ])("is refused with %s, and stopped", (_, list) => {
    const { pool, made, ask, now } = withBudgets();
    ask();
    now(list);
    expect(pool.sourcesFor("user-a")).toEqual({
      ok: false,
      reason: "refused",
      code: "budgets-unclear",
    });
    expect(made.map(({ stops }) => stops)).toEqual([1, 1]);
  });
});
