// What a row is: every kind of transfer, category and account.

import { expect, it } from "vitest";
import type { Account, CategoryGroup } from "../actual/index.js";
import { row } from "../testing/rows.js";
import { flowIn } from "./spending.js";

const account = (id: string, offBudget = false): Account => ({
  id,
  name: id,
  offBudget,
  closed: false,
  balance: 0,
});
const category = (id: string, income = false) => ({
  id,
  name: id,
  income,
  hidden: false,
});
const GROUPS: CategoryGroup[] = [
  {
    ...category("daily"),
    categories: [category("food"), category("cashback", true)],
  },
];
const flowOf = flowIn(
  [account("checking"), account("card"), account("pension", true)],
  GROUPS,
);

it.each([
  ["a purchase", { categoryId: "food" }, "spending"],
  ["a refund", { categoryId: "food", amount: 100 }, "spending"],
  ["an uncategorized purchase", {}, "spending"],
  ["an uncategorized deposit", { amount: 100 }, "uncategorized-income"],
  ["income in a spending group", { categoryId: "cashback" }, "income"],
  ["a starting balance", { startingBalance: true }, "starting-balance"],
  ["an off-budget row", { accountId: "pension" }, "off-budget"],
  ["a transfer", { transferAccountId: "card" }, "transfer"],
  [
    "a transfer whose payee is gone",
    { transferId: "other", categoryId: "food" },
    "transfer",
  ],
  [
    "a categorized transfer off budget",
    { transferAccountId: "pension", categoryId: "food" },
    "spending",
  ],
  [
    "an uncategorized transfer off budget",
    { transferAccountId: "pension" },
    "uncategorized-transfer",
  ],
])("%s", (_, fields, flow) => {
  expect(flowOf(row(fields))).toBe(flow);
});
