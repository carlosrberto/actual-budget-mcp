// The pool: one source per person and revision, made on first use and
// kept; whoever the directory doesn't give gets none, and loses the one
// they had; a source replaced is stopped once, and the next one waits for
// its workers to be gone.

import { describe, expect, it } from "vitest";
import {
  type FakeList,
  fakeList,
  fakePerson,
  found,
} from "../testing/fake-people.js";
import type { Person } from "./directory.js";
import { createPrincipalPool, type PoolAnswer } from "./pool.js";
import type { WorkerSource } from "./worker-source.js";

interface Made {
  readonly person: Person;
  readonly source: WorkerSource;
  readonly after: Promise<void> | undefined;
  stops: number;
  disposed: number;
  /** Its workers are gone: until then, its stop waits. */
  end(): void;
}

function setup(people: FakeList) {
  const made: Made[] = [];
  const pool = createPrincipalPool(people, (person, after) => {
    let end: () => void = () => undefined;
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    const one: Made = {
      person,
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
  return answer.source;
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
    const userA = sourceOf(pool.sourceFor("user-a"));
    const userB = sourceOf(pool.sourceFor("user-b"));
    expect(sourceOf(pool.sourceFor("user-a"))).toBe(userA);
    expect(userB).not.toBe(userA);
    expect(made.map(({ person }) => person.id)).toEqual(["user-a", "user-b"]);
    expect(made.map(({ after }) => after)).toEqual([undefined, undefined]);
    expect(pool.sourceFor("user-b")).toMatchObject({
      person: { id: "user-b", writes: true },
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
    expect(pool.sourceFor("user-a")).toEqual({ ok: false, ...refusal });
    expect(made).toEqual([]);
  });

  it("makes another for a new revision, and stops the old one once", async () => {
    const people = two();
    const { pool, made } = setup(people);
    const old = sourceOf(pool.sourceFor("user-a"));
    const other = sourceOf(pool.sourceFor("user-b"));
    people.answers.set("user-a", found(fakePerson("user-a", { revision: 1 })));
    const next = sourceOf(pool.sourceFor("user-a"));
    expect(next).not.toBe(old);
    expect(sourceOf(pool.sourceFor("user-a"))).toBe(next);
    expect(sourceOf(pool.sourceFor("user-b"))).toBe(other);
    expect(made.map(({ stops }) => stops)).toEqual([1, 0, 0]);
    // The next one waits for the old one's workers, however long they take.
    expect(await settled(made[2]?.after)).toBe(false);
    made[0]?.end();
    expect(await settled(made[2]?.after)).toBe(true);
  });

  it("waits for every source before, not only the last", async () => {
    const people = two();
    const { pool, made } = setup(people);
    for (const revision of [1, 2, 3]) {
      people.answers.set("user-a", found(fakePerson("user-a", { revision })));
      pool.sourceFor("user-a");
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
    pool.sourceFor("user-a");
    people.answers.set("user-a", answer);
    expect(pool.sourceFor("user-a").ok).toBe(false);
    expect(pool.sourceFor("user-a").ok).toBe(false);
    expect(made.map(({ stops }) => stops)).toEqual([1]);
  });

  it("keeps the source of someone it can't tell about now", () => {
    const people = two();
    const { pool, made } = setup(people);
    const source = sourceOf(pool.sourceFor("user-a"));
    people.answers.set("user-a", { kind: "unavailable", code: "x" });
    expect(pool.sourceFor("user-a").ok).toBe(false);
    people.answers.set("user-a", found(fakePerson("user-a")));
    expect(sourceOf(pool.sourceFor("user-a"))).toBe(source);
    expect(made[0]?.stops).toBe(0);
  });

  it("drops one person's, and says when its workers are gone", async () => {
    const { pool, made } = setup(two());
    pool.sourceFor("user-a");
    pool.sourceFor("user-b");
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
    pool.sourceFor("user-a");
    expect(made[2]?.after).toBeUndefined();
  });

  it("stops every source it made, those being replaced included", async () => {
    const people = two();
    const { pool, made } = setup(people);
    pool.sourceFor("user-a");
    pool.sourceFor("user-b");
    people.answers.set("user-a", found(fakePerson("user-a", { revision: 1 })));
    pool.sourceFor("user-a");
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
    expect(pool.sourceFor("user-a").ok).toBe(true);
    expect(made[0]?.disposed).toBe(1);
  });
});
