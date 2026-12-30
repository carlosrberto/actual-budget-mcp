// Creating, changing and deleting category groups, through MCP against the
// real Actual. User S's budget of groups is this file's alone.

import * as api from "@actual-app/api";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import { type HoldProxy, startHoldProxy } from "../harness/hold-proxy.js";
import { groupsOf, now } from "./categories.js";
import { context } from "./helpers.js";
import { inActual } from "./in-actual.js";
import { loggedText, logLines } from "./mcp.js";
import { cutShort, type Writer, writer } from "./writes.js";

type Args = Record<string, unknown>;

interface GroupAnswer {
  readonly created?: boolean;
  readonly changed?: boolean;
  readonly deleted?: boolean;
  readonly group: { readonly id: string; readonly name: string };
}

const CREATE = "create_category_group";
const UPDATE = "update_category_group";
const DELETE = "delete_category_group";

const { userSGroups, serverUrl } = context();

let proxy: HoldProxy;
let s: Writer;
beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
  s = await writer(userSGroups, { [ENV.serverUrl]: proxy.url });
});
afterAll(async () => {
  await s?.server.close();
  await proxy?.close();
});

const call = (tool: string, args: Args) => s.call<GroupAnswer>(tool, args);
const names = async () => (await groupsOf(s)).map(({ name }) => name);

/** Refused, or answered as a repeat, with Actual's server as it was. */
async function unchanged<T>(run: () => Promise<T>): Promise<T> {
  const before = await s.messages();
  const answer = await run();
  expect(await s.messages()).toBe(before);
  return answer;
}
const refused = (tool: string, args: Args) =>
  unchanged(() => s.refused(tool, args));
const repeated = (tool: string, args: Args) =>
  unchanged(() => call(tool, args));

it("creates one last, or where the call says, in one change", async () => {
  expect(await names()).toEqual([
    "🏠 Home",
    "Shut",
    "Empty",
    "Attic",
    "Income",
  ]);
  await call(CREATE, { name: "Trips" });
  const asked = Date.now();
  const placed = { name: "Fun", position: { before: "Shut" } };
  expect(await call(CREATE, placed)).toMatchObject({
    created: true,
    group: {
      income: false,
      categories: 0,
      after: { name: "🏠 Home" },
      before: { name: "Shut" },
    },
  });
  expect(proxy.changesSince(asked)).toBe(1);
  expect(await names()).toEqual([
    "🏠 Home",
    "Fun",
    "Shut",
    "Empty",
    "Attic",
    "Trips",
    "Income",
  ]);
  expect(await repeated(CREATE, placed)).toMatchObject({ created: false });
});

it("moves one, which Actual's own library then sees there", async () => {
  const move = (position: unknown) => ({
    group: "Fun",
    current: { name: "Fun", hidden: false },
    changes: { position },
  });
  for (const [position, place] of [
    ["start", 0],
    ["end", 5],
    [{ after: "🏠 Home" }, 1],
    [{ before: "Attic" }, 3],
  ] as const) {
    expect(await call(UPDATE, move(position))).toMatchObject({ changed: true });
    expect((await names()).indexOf("Fun")).toBe(place);
    expect(await repeated(UPDATE, move(position))).toMatchObject({
      changed: false,
    });
  }
  const seen = await inActual(userSGroups, () => api.getCategoryGroups());
  expect(seen.map(({ name }) => name)).toEqual(await names());
  // Income is after them all: no place is next to it.
  expect(await refused(UPDATE, move({ after: "Income" }))).toMatch(
    /isn't in the list/,
  );
});

it("renames one and hides it, with its categories, and shows it again", async () => {
  const args = {
    group: "🏠 Home",
    current: { name: "🏠 Home", hidden: false },
    changes: { name: "House", hidden: true },
  };
  expect(await call(UPDATE, args)).toMatchObject({
    changed: true,
    previous: { name: "🏠 Home" },
    group: { name: "House", hidden: true, categories: 1 },
    foundByNewName: false,
  });
  expect(await repeated(UPDATE, args)).toMatchObject({
    changed: false,
    group: { name: "House" },
    foundByNewName: true,
  });
  const listed = async () =>
    JSON.stringify(await s.call<object>("list_categories", {}));
  expect(await listed()).not.toMatch(/House|Rent/);
  await call(UPDATE, {
    group: "House",
    current: { name: "House", hidden: true },
    changes: { hidden: false },
  });
  expect(await listed()).toMatch(/House.*Rent/);
});

it("says when a misspelled group was found by its new name", async () => {
  // It can't be told from a repeat, and nothing is saved.
  const args = (name: string) => ({
    group: "Fnu",
    current: { name: "Fnu", hidden: false },
    changes: { name },
  });
  expect(await repeated(UPDATE, args("Trips"))).toMatchObject({
    changed: false,
    group: { name: "Trips" },
    foundByNewName: true,
  });
  // Attic is hidden, which this one isn't said to be.
  expect(await refused(UPDATE, args("Attic"))).toMatch(/not-found/);
});

it.each<[string, string, Args, RegExp]>([
  ["a name that is taken", CREATE, { name: "attic" }, /it may be hidden/],
  [
    "renaming to one",
    UPDATE,
    {
      group: "Fun",
      current: { name: "Fun", hidden: false },
      changes: { name: "INCOME" },
    },
    /name already/,
  ],
  [
    "hiding income",
    UPDATE,
    {
      group: "Income",
      current: { name: "Income", hidden: false },
      changes: { hidden: true },
    },
    /can't be hidden/,
  ],
  [
    "deleting income",
    DELETE,
    { group: "Income", current: { name: "Income", hidden: false } },
    /can't be deleted/,
  ],
  [
    "deleting one with a hidden category alone",
    DELETE,
    { group: "Shut", current: { name: "Shut", hidden: false } },
    /1 category in it, of which 1 hidden/,
  ],
  [
    "what isn't as the call says",
    DELETE,
    { group: "Empty", current: { name: "Empty", hidden: true } },
    /changed-since/,
  ],
  [
    "a name that is only close",
    DELETE,
    { group: "Home", current: { name: "Home", hidden: false } },
    /not-found/,
  ],
])("refuses %s", async (_, tool, args, why) => {
  expect(await refused(tool, args)).toMatch(why);
});

it("deletes one once its last category moved out, and once only", async () => {
  await s.call("update_category", {
    category: "Stamps",
    current: now("Stamps", "Shut", true),
    changes: { group: "Fun" },
  });
  const args = { group: "Shut", current: { name: "Shut", hidden: false } };
  expect(await call(DELETE, args)).toMatchObject({ deleted: true });
  expect(await names()).not.toContain("Shut");
  expect(await repeated(DELETE, args)).toMatchObject({ deleted: false });
  // One deleted category in it doesn't count, nor comes back.
  await s.call("create_category", { name: "Brief", group: "Empty" });
  await s.call("delete_category", {
    category: "Brief",
    current: now("Brief", "Empty"),
  });
  await call(DELETE, {
    group: "Empty",
    current: { name: "Empty", hidden: false },
  });
  expect(JSON.stringify(await groupsOf(s))).not.toMatch(/Brief|Empty/);
});

it("keeps one that a rule has in a condition", async () => {
  const id = (await groupsOf(s)).find(({ name }) => name === "Attic")?.id;
  await inActual(userSGroups, () =>
    api.createRule({
      stage: null,
      conditionsOp: "and",
      conditions: [{ field: "category_group", op: "is", value: id }],
      actions: [{ op: "set", field: "notes", value: "attic" }],
    } as unknown as Parameters<typeof api.createRule>[0]),
  );
  expect(
    await refused(DELETE, {
      group: "Attic",
      current: { name: "Attic", hidden: true },
    }),
  ).toMatch(/1 rule has the group in a condition/);
});

it.each<[string, () => void, boolean]>([
  ["answer was lost", () => proxy.releaseLosingAnswer(), false],
  ["request never got there", () => proxy.refuse(), true],
])(
  "is unconfirmed when the %s, and a repeat makes it so once",
  async (what, end, madeByRepeat) => {
    const name = `Cut ${what}`;
    const current = { name, hidden: false };
    const steps: [string, Args, "created" | "changed" | "deleted"][] = [
      [CREATE, { name, position: "start" }, "created"],
      [
        UPDATE,
        { group: name, current, changes: { name: `${name}!` } },
        "changed",
      ],
      [
        DELETE,
        { group: `${name}!`, current: { ...current, name: `${name}!` } },
        "deleted",
      ],
    ];
    for (const [tool, args, done] of steps) {
      expect(await cutShort(s, proxy, tool, args, end)).toContain(
        "write-unconfirmed",
      );
      expect((await call(tool, args))[done]).toBe(madeByRepeat);
    }
    expect(await names()).not.toContain(`${name}!`);
  },
);

it("logs ids alone", async () => {
  const text = s.server.stderr();
  const writes = logLines(text).filter(({ event }) => event === "write");
  expect(writes.length).toBeGreaterThan(8);
  expect(loggedText(text)).not.toMatch(/Home|House|Trips|Attic|Cut /);
});
