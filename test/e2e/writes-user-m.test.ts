// Setting and moving budgeted amounts of an envelope budget, through MCP
// against the real Actual: what changes and nothing else, what is refused,
// and that a repeat after a lost answer never moves twice. User M's
// envelope budget is this file's alone.

import * as api from "@actual-app/api";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import {
  type HoldProxy,
  SYNC_PATH,
  startHoldProxy,
} from "../harness/hold-proxy.js";
import { USER_M_TO_BUDGET } from "../seed/user-m.js";
import { type BudgetedAnswer, from, monthOf } from "./budgeted.js";
import { context, heldDuring } from "./helpers.js";
import { inActual, notesOf } from "./in-actual.js";
import { leakedSecrets, loggedText, logLines } from "./mcp.js";
import { cutShort, type Writer, writer } from "./writes.js";

type Args = Record<string, unknown>;

const NOVEMBER = "2026-11";
const DECEMBER = "2026-12";
const SET = "update_budget_month_amounts";
const MOVE = "move_budgeted_amount";
/** As Actual writes the line, on whichever day the tests run. */
const LINE = /^- Reassigned ([\d.,]+) from (.+) → (.+) on [A-Z][a-z]+ \d\d$/;

const { userM, serverUrl } = context();
const idOf = (key: string) => userM.categoryIds[key] as string;

let proxy: HoldProxy;
let m: Writer;
beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
  m = await writer(userM, { [ENV.serverUrl]: proxy.url });
});
afterAll(async () => {
  await m?.server.close();
  await proxy?.close();
});

const set = (month: string, ...categories: [string, string, string][]) => ({
  month,
  categories: categories.map(([category, currentAmount, amount]) => ({
    category,
    currentAmount,
    amount,
  })),
});
const call = (tool: string, args: Args) => m.call<BudgetedAnswer>(tool, args);

/** Refused, with Actual's server as it was. */
async function refused(tool: string, args: Args): Promise<string> {
  const before = await m.messages();
  const said = await m.refused(tool, args);
  expect(await m.messages()).toBe(before);
  return said;
}

const toBudgetOf = async (month: string) => {
  const { totals } = await monthOf(m, month);
  return totals.budgetType === "envelope" ? totals.toBudget.cents : null;
};

it("starts as worked out by hand", async () => {
  expect(await toBudgetOf(NOVEMBER)).toBe(USER_M_TO_BUDGET.november);
  expect(await toBudgetOf(DECEMBER)).toBe(USER_M_TO_BUDGET.december);
});

it("sets one amount, which every reader then sees, and later months follow", async () => {
  const before = await monthOf(m, NOVEMBER);
  const stored = await m.messages();
  const answer = await call(SET, set(NOVEMBER, ["Food", "400.00", "430"]));
  expect(await m.messages()).toBe(stored + 1);
  expect(answer).toMatchObject({
    changed: true,
    categories: [
      {
        category: { name: "Food" },
        budgeted: from(40000, 43000),
        balance: from(-5000, -2000),
        negative: true,
      },
    ],
    toBudget: from(413000, 410000),
  });
  const after = await monthOf(m, NOVEMBER);
  expect(after.totals).toEqual(answer.totals);
  expect(after.budgeted).toEqual({ ...before.budgeted, Food: 43000 });
  // 410000 and the 5000 held, less the 2000 still overspent.
  expect(await toBudgetOf(DECEMBER)).toBe(413000);
  // And Actual's own library, on another copy.
  const seen = await inActual(userM, () => api.getBudgetMonth(NOVEMBER));
  expect(seen).toMatchObject({ toBudget: 410000, forNextMonth: 5000 });
});

it("sets several, a hidden one and one never budgeted, and nothing else", async () => {
  const before = await monthOf(m, NOVEMBER);
  const args = set(
    NOVEMBER,
    ["Fun", "100", "120"],
    ["Gifts", "20", "0"],
    [idOf("clothes"), "0", "-15.50"],
    ["Holiday", "300", "300"],
  );
  const asked = proxy.requests.length;
  const answer = await call(SET, args);
  // The open's sync, and the one that sends all of them.
  expect(
    proxy.requests.slice(asked).filter((line) => line.endsWith(SYNC_PATH)),
  ).toHaveLength(2);
  expect(answer.categories).toMatchObject([
    { changed: true, budgeted: from(10000, 12000) },
    { changed: true, hidden: true, budgeted: from(2000, 0) },
    { changed: true, budgeted: from(0, -1550), negative: true },
    { changed: false, budgeted: from(30000, 30000), negative: true },
  ]);
  const after = await monthOf(m, NOVEMBER);
  expect(after.budgeted).toEqual({
    ...before.budgeted,
    Fun: 12000,
    Gifts: 0,
    Clothes: -1550,
  });
  expect(after.totals).toMatchObject({ heldForNextMonth: { cents: 5000 } });
  // Overspending stays where it was set to, also in the months after.
  for (const month of [NOVEMBER, DECEMBER]) {
    const { lines } = await monthOf(m, month);
    expect(lines.get("Holiday")).toMatchObject({
      rollsOverOverspending: true,
      balance: { cents: -2000 },
    });
  }

  const stored = await m.messages();
  expect(await call(SET, args)).toMatchObject({ changed: false });
  expect(await m.messages()).toBe(stored);
});

it.each<[string, string, Args, RegExp]>([
  [
    "a list with one stale amount",
    SET,
    set(NOVEMBER, ["Fun", "120", "1"], ["Food", "1", "2"]),
    /changed-since.*categories\[1\] has \$430\.00/,
  ],
  [
    "income",
    SET,
    set(NOVEMBER, ["Fun", "120", "1"], ["Salary", "0", "5"]),
    /invalid-request.*categories\[1\] is income/,
  ],
  [
    "a month past the last one",
    SET,
    set("2039-01", ["Food", "0", "5"]),
    /not-found.*no such month/,
  ],
  [
    "a move with one side stale",
    MOVE,
    {
      month: NOVEMBER,
      from: "Fun",
      to: "Food",
      amount: "5",
      fromBudgeted: "120",
      toBudgeted: "400",
    },
    /changed-since.*`to` has \$430\.00/,
  ],
  [
    "a move from income",
    MOVE,
    {
      month: NOVEMBER,
      from: "Salary",
      to: "Food",
      amount: "5",
      fromBudgeted: "0",
      toBudgeted: "430",
    },
    /spending categories only/,
  ],
  [
    "a move to the same category",
    MOVE,
    {
      month: NOVEMBER,
      from: "Food",
      to: "Food",
      amount: "5",
      fromBudgeted: "430",
      toBudgeted: "430",
    },
    /two different categories/,
  ],
])("refuses %s, and saves nothing", async (_, tool, args, why) => {
  const months = () => inActual(userM, () => api.getBudgetMonths());
  const before = await months();
  const said = await refused(tool, args);
  expect(said).toMatch(why);
  // Which one by its place, never by the budget's own text.
  expect(said).not.toMatch(/Food|Fun|Salary/);
  expect(await months()).toEqual(before);
});

it("moves an amount with Actual's line after the notes there were, once", async () => {
  await inActual(userM, (library) =>
    library.send("notes-save", {
      id: `budget-${NOVEMBER}`,
      note: "Birthday month",
    }),
  );
  const before = await monthOf(m, NOVEMBER);
  const args = {
    month: NOVEMBER,
    from: "Fun",
    to: "Food",
    amount: "20",
    fromBudgeted: "120.00",
    toBudgeted: "430.00",
  };
  const stored = await m.messages();
  expect(await call(MOVE, args)).toMatchObject({
    changed: true,
    categories: [
      { budgeted: from(12000, 10000), negative: false },
      { budgeted: from(43000, 45000), balance: from(-2000, 0) },
    ],
  });
  // Both amounts, and the notes.
  expect(await m.messages()).toBe(stored + 3);
  // The same call again.
  expect(await call(MOVE, args)).toMatchObject({
    changed: false,
    categories: [
      { changed: false, budgeted: from(10000, 10000) },
      { changed: false, budgeted: from(45000, 45000) },
    ],
  });
  expect(await m.messages()).toBe(stored + 3);
  const after = await monthOf(m, NOVEMBER);
  expect(after.budgeted).toEqual({
    ...before.budgeted,
    Fun: 10000,
    Food: 45000,
  });
  // Moved within the budget: To Budget and every total stay.
  expect(after.totals).toEqual(before.totals);
  const [mine, line, ...more] = await notesOf(userM, NOVEMBER);
  expect(mine).toBe("Birthday month");
  expect(line?.match(LINE)?.slice(1)).toEqual(["20.00", "Fun", "Food"]);
  expect(more).toEqual([]);
});

it("moves more than a category has, and says that it is negative", async () => {
  const answer = await call(MOVE, {
    month: DECEMBER,
    from: "Clothes",
    to: "Gifts",
    amount: "500",
    fromBudgeted: "0",
    toBudgeted: "0",
  });
  expect(answer).toMatchObject({
    categories: [
      { budgeted: from(0, -50000), negative: true },
      { budgeted: from(0, 50000), hidden: true, negative: false },
    ],
  });
  expect(answer.toBudget?.now).toEqual(answer.toBudget?.before);
});

const LOST = [
  ["never reached Actual", "2027-01", () => proxy.refuse(), true],
  [
    "reached it, its answer lost",
    "2027-02",
    () => proxy.releaseLosingAnswer(),
    false,
  ],
] as const;

it.each(LOST)(
  "says that a change that %s may be saved, and a repeat makes it once",
  async (_, month, end, madeByRepeat) => {
    const several = set(month, ["Food", "0", "100"], ["Fun", "0", "40"]);
    expect(await cutShort(m, proxy, SET, several, end)).toContain(
      "write-unconfirmed",
    );
    // All of them or none, whichever it was.
    const { budgeted } = await monthOf(m, month);
    const [food, fun] = madeByRepeat ? [0, 0] : [10000, 4000];
    expect(budgeted).toMatchObject({ Food: food, Fun: fun });
    expect((await call(SET, several)).changed).toBe(madeByRepeat);

    const move = {
      month,
      from: "Food",
      to: "Fun",
      amount: "30",
      fromBudgeted: "100",
      toBudgeted: "40",
    };
    expect(await cutShort(m, proxy, MOVE, move, end)).toContain(
      "write-unconfirmed",
    );
    expect(await notesOf(userM, month)).toHaveLength(madeByRepeat ? 0 : 1);
    expect((await call(MOVE, move)).changed).toBe(madeByRepeat);
    expect((await monthOf(m, month)).budgeted).toMatchObject({
      Food: 7000,
      Fun: 7000,
    });
    expect(await notesOf(userM, month)).toHaveLength(1);
  },
);

it("doesn't say that it moved when someone changed one side meanwhile", async () => {
  const month = "2027-03";
  const move = {
    month,
    from: "Food",
    to: "Fun",
    amount: "10",
    fromBudgeted: "0",
    toBudgeted: "0",
  };
  const opening = proxy.holdNext(SYNC_PATH);
  const answering = m.refused(MOVE, move);
  await heldDuring(opening.held, answering);
  const sending = proxy.holdNext(SYNC_PATH);
  proxy.release();
  await heldDuring(sending.held, answering);
  await inActual(userM, () => api.setBudgetAmount(month, idOf("fun"), 7700));
  proxy.release();
  expect(await answering).toContain("write-unconfirmed");
  expect((await monthOf(m, month)).budgeted).toMatchObject({
    Food: -1000,
    Fun: 7700,
  });
  // The repeat says how it is, and moves nothing more.
  expect(await refused(MOVE, move)).toMatch(/changed-since.*\$77\.00/);
});

it("logged each by its categories' ids, and nothing of what was asked", () => {
  const text = m.server.stderr();
  const writes = logLines(text).filter((line) => line.event === "write");
  const [food, fun, clothes, gifts] = [
    idOf("food"),
    idOf("fun"),
    idOf("clothes"),
    idOf("gifts"),
  ];
  expect(writes.map(({ outcome, ids }) => [outcome, ids])).toEqual([
    ["ok", [food]],
    ["ok", [fun, gifts, clothes]],
    ["ok", [fun, food]],
    ["ok", [clothes, gifts]],
    // Never reached Actual: set and moved by the repeats.
    ["failed", [food, fun]],
    ["ok", [food, fun]],
    ["failed", [food, fun]],
    ["ok", [food, fun]],
    // Its answer lost: nothing left for the repeats.
    ["failed", [food, fun]],
    ["failed", [food, fun]],
    ["failed", [food, fun]],
  ]);
  const said = loggedText(text);
  for (const word of ["Food", "Holiday", NOVEMBER, "430", "43000", "$"]) {
    expect(said).not.toContain(word);
  }
  expect(leakedSecrets(text, [userM.apiKey])).toEqual([]);
  expect(m.server.stdoutProblems()).toEqual([]);
});
