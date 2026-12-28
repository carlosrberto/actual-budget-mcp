// Who may be served, over several lists: one match is that person, two
// are a refusal whichever list they are in, and a list that can't be read
// is never taken for one without them.

import { describe, expect, it } from "vitest";
import { fakeList, fakePerson, found } from "../testing/fake-people.js";
import { budgetId } from "./budget-names.js";
import {
  createDirectory,
  type Found,
  fileList,
  type Identity,
} from "./directory.js";
import type { Principal, PrincipalBudget } from "./map.js";

const identity = (value: string | readonly string[]): Identity => ({
  issuer: "https://id.example.test",
  claim: "sub",
  value,
});

const NONE: Found = { kind: "none" };
const SEVERAL: Found = { kind: "several" };
const DISABLED: Found = { kind: "refused", code: "person-disabled" };
const UNREADABLE: Found = { kind: "unavailable", code: "list-unreadable" };
const USER_A = found(fakePerson("user-a"));
const USER_B = found(fakePerson("user-b"));

describe("the directory", () => {
  it.each<[string, Found[], Found]>([
    ["nobody without a list", [], NONE],
    ["nobody when no list has them", [NONE, NONE], NONE],
    ["the one, in the first list", [USER_A, NONE], USER_A],
    ["the one, in the second", [NONE, USER_A], USER_A],
    ["no one of two people", [USER_A, USER_B], SEVERAL],
    ["no one of the same person twice", [USER_A, USER_A], SEVERAL],
    ["no one when a list has two", [SEVERAL, NONE], SEVERAL],
    ["no one of a list with two and one with one", [USER_A, SEVERAL], SEVERAL],
    ["a refusal, as it is", [NONE, DISABLED], DISABLED],
    ["no pass around a refusal in another list", [USER_A, DISABLED], SEVERAL],
    ["that it can't tell", [NONE, UNREADABLE], UNREADABLE],
    ["whom a list that can be read has", [USER_A, UNREADABLE], USER_A],
    ["a refusal, whatever can't be read", [SEVERAL, UNREADABLE], SEVERAL],
  ])("finds %s", (_, answers, expected) => {
    const directory = createDirectory(
      answers.map((answer) => fakeList({ them: answer })),
    );
    expect(directory.find(identity("them"))).toEqual(expected);
    expect(directory.byId("them")).toEqual(expected);
  });
});

describe("the principals file as a list", () => {
  const budget = (
    syncId: string,
    more: Partial<PrincipalBudget> = {},
  ): PrincipalBudget => ({
    name: null,
    serverUrl: "https://actual.example.test",
    syncId,
    apiKey: { file: "/secrets/key" },
    writes: false,
    ...more,
  });
  const principal = (id: string, more: Partial<Principal> = {}): Principal => ({
    id,
    budgets: [budget(`sync-${id}`)],
    ...more,
  });
  const list = fileList({
    principals: [
      principal("user-a", { oidcIdentity: "subject-a" }),
      principal("user-b", {
        oidcIdentity: "subject-b",
        budgets: [
          budget("sync-home", {
            name: "Home",
            encryptionPassword: { file: "/secrets/b-password" },
            writes: true,
          }),
          budget("sync-shop", { name: "Shop", apiKey: { file: "/other" } }),
        ],
      }),
      principal("user-c"),
      principal("user-d"),
      principal("user-d"),
    ],
  });
  const idOf = (answer: Found) =>
    answer.kind === "person" ? answer.person.id : answer.kind;

  it("finds each by their identity, whatever the claim, and by id", () => {
    expect(idOf(list.find(identity("subject-a")))).toBe("user-a");
    expect(idOf(list.find(identity("subject-b")))).toBe("user-b");
    expect(idOf(list.byId("user-c"))).toBe("user-c");
  });

  it.each([
    "subject-c",
    "Subject-a",
    "subject-a ",
    "subject",
    "user-a",
    "",
    "undefined",
    "__proto__",
    "constructor",
  ])("has nobody who is %j", (value) => {
    expect(list.find(identity(value))).toEqual(NONE);
  });

  it("matches any value of a list, and only one person", () => {
    const groups = (...values: string[]) => idOf(list.find(identity(values)));
    expect(groups("others", "subject-b")).toBe("user-b");
    expect(groups("subject-b", "subject-b")).toBe("user-b");
    expect(groups("others")).toBe("none");
    expect(groups()).toBe("none");
    expect(groups("subject-a", "subject-b")).toBe("several");
  });

  it("refuses an id it has twice, or not at all", () => {
    expect(list.byId("user-d")).toEqual(SEVERAL);
    expect(list.byId("user-z")).toEqual(NONE);
  });

  it("gives a worker each budget's own, the secrets still as paths", () => {
    const answer = list.byId("user-b");
    if (answer.kind !== "person") throw new Error("not found");
    const [home, shop] = answer.person.budgets;
    expect(home).toMatchObject({ name: "Home", writes: true });
    expect(home?.workerSpec()).toEqual({
      serverUrl: "https://actual.example.test",
      syncId: "sync-home",
      apiKey: { file: "/secrets/key" },
      encryptionPassword: { file: "/secrets/b-password" },
    });
    expect(shop).toMatchObject({ name: "Shop", writes: false });
    expect(shop?.workerSpec()).toEqual({
      serverUrl: "https://actual.example.test",
      syncId: "sync-shop",
      apiKey: { file: "/other" },
    });
  });

  it("calls each budget something that says neither its name nor its Sync ID", () => {
    const answer = list.byId("user-b");
    if (answer.kind !== "person") throw new Error("not found");
    const ids = answer.person.budgets.map(({ id }) => id);
    expect(ids).toEqual([budgetId("sync-home"), budgetId("sync-shop")]);
    expect(ids.join()).not.toMatch(/home|shop|sync/i);
  });
});
