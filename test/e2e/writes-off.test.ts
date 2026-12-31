// Two people on one server over HTTP, writes on for one of them only: the
// other has no tool that changes anything, and a call to one that a
// client makes up is refused before anything is asked of Actual. Nothing
// is changed here: these budgets are other tests' too.

import { afterAll, beforeAll, expect, it } from "vitest";
import { CHANGE_TOOLS, TOOLS } from "../../src/tools/index.js";
import { type HoldProxy, startHoldProxy } from "../harness/hold-proxy.js";
import { context, refusal } from "./helpers.js";
import { connect, deployment, type HttpServer, startHttp } from "./http.js";
import { logLines } from "./mcp.js";

let proxy: HoldProxy;
let server: HttpServer;
let tokens: { readonly a: string; readonly b: string };

beforeAll(async () => {
  proxy = await startHoldProxy(context().serverUrl);
  const place = await deployment(proxy.url, {}, ["user-b"]);
  tokens = {
    a: await place.tokenFor("user-a"),
    b: await place.tokenFor("user-b"),
  };
  server = await startHttp(place.env);
});
afterAll(async () => {
  await server?.stop();
  await proxy?.close();
});

const CURRENT = {
  account: "Everyday Checking",
  date: "2026-12-01",
  amountCents: -100,
  payee: null,
  category: null,
  notes: null,
};

const CALLS = [
  {
    name: "create_transaction",
    arguments: {
      account: "Everyday Checking",
      date: "2026-12-01",
      amount: "1",
      direction: "out",
      requestKey: "writes-off-1",
    },
  },
  {
    name: "create_statement_transactions",
    arguments: {
      account: "Everyday Checking",
      transactions: [{ date: "2026-12-01", amount: "-1" }],
      requestKey: "writes-off-statement",
    },
  },
  {
    name: "create_transfer",
    arguments: {
      from: "Everyday Checking",
      to: "Travel Card",
      date: "2026-12-01",
      amount: "1",
      requestKey: "writes-off-2",
    },
  },
  {
    name: "update_transaction_category",
    arguments: { transactionId: "t", category: null, currentCategory: null },
  },
  {
    name: "update_transactions_cleared",
    arguments: {
      cleared: true,
      transactions: [
        { transactionId: "t", date: "2026-12-01", amountCents: -100 },
      ],
    },
  },
  {
    name: "reconcile_account",
    arguments: {
      account: "Everyday Checking",
      bankBalance: "1.00",
      toLockCount: 1,
    },
  },
  {
    name: "update_transaction",
    arguments: {
      transactionId: "t",
      current: CURRENT,
      changes: { notes: "x" },
    },
  },
  {
    name: "delete_transaction",
    arguments: { transactionId: "t", current: CURRENT },
  },
  {
    name: "update_budget_month_amounts",
    arguments: {
      month: "2026-10",
      categories: [
        { category: "Groceries", currentAmount: "0", amount: "1.00" },
      ],
    },
  },
  {
    name: "move_budgeted_amount",
    arguments: {
      month: "2026-10",
      from: "Groceries",
      to: "Rent",
      amount: "1",
      fromBudgeted: "0",
      toBudgeted: "0",
    },
  },
  {
    name: "update_transaction_schedule",
    arguments: { transactionId: "t", schedule: null, currentSchedule: null },
  },
  {
    name: "update_schedule",
    arguments: {
      schedule: "s",
      current: {
        amount: { kind: "exact", amount: "-1" },
        dates: { once: "2027-01-01" },
      },
      changes: { amount: { kind: "exact", amount: "-2" } },
    },
  },
  {
    name: "create_schedule_payment",
    arguments: {
      schedule: "s",
      dueDate: "2026-12-01",
      date: "2026-12-01",
      requestKey: "writes-off-3",
    },
  },
  {
    name: "update_schedule_next_date",
    arguments: { schedule: "s", skipDate: "2027-01-01" },
  },
  {
    name: "create_schedule",
    arguments: {
      name: "s",
      account: "Everyday Checking",
      newPayee: "p",
      amount: { kind: "exact", amount: "-1" },
      dates: { once: "2027-01-01" },
      requestKey: "writes-off-4",
    },
  },
  {
    name: "create_budget_automation",
    arguments: {
      category: "c",
      automation: {
        kind: "fixed-amount",
        amount: "1",
        starting: "2026-12-01",
      },
      currentAutomations: [],
    },
  },
  {
    name: "delete_budget_automation",
    arguments: { category: "c", automation: "a", currentAutomations: ["a"] },
  },
  {
    name: "apply_budget_automations",
    arguments: {
      month: "2026-12",
      categories: [{ category: "c", currentAmount: "0", newAmount: "1" }],
    },
  },
  { name: "create_category", arguments: { name: "Books", group: "Usual" } },
  {
    name: "update_category",
    arguments: {
      category: "Groceries",
      current: { name: "Groceries", group: "Usual", hidden: false },
      changes: { hidden: true },
    },
  },
  {
    name: "delete_category",
    arguments: {
      category: "Groceries",
      current: { name: "Groceries", group: "Usual", hidden: false },
    },
  },
  { name: "create_category_group", arguments: { name: "Trips" } },
  {
    name: "update_category_group",
    arguments: {
      group: "Usual",
      current: { name: "Usual", hidden: false },
      changes: { hidden: true },
    },
  },
  {
    name: "delete_category_group",
    arguments: { group: "Usual", current: { name: "Usual", hidden: false } },
  },
  {
    name: "create_rule",
    arguments: {
      conditions: [{ field: "notes", op: "contains", value: "x" }],
      actions: [{ does: "set-category", value: "Groceries" }],
    },
  },
  {
    name: "update_rule",
    arguments: { rule: "r", current: "x", changes: { stage: "pre" } },
  },
  { name: "delete_rule", arguments: { rule: "r", current: "x" } },
  {
    name: "merge_payees",
    arguments: { keep: "a", merge: "b", transactionCount: 0 },
  },
];

it("offers the tools that change a budget to whoever has writes on, and no one else", async () => {
  const names = async (token: string) => {
    const client = await connect(server.url, token);
    const { tools } = await client.listTools();
    await client.close();
    return tools;
  };
  const readOnly = await names(tokens.a);
  expect(readOnly.map(({ name }) => name)).toEqual(
    TOOLS.map(({ name }) => name),
  );
  expect(readOnly.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
  const all = await names(tokens.b);
  expect(all).toHaveLength(TOOLS.length + CHANGE_TOOLS.length);
  const writing = all.filter((tool) => !tool.annotations?.readOnlyHint);
  expect(writing.map(({ name }) => name)).toEqual(
    CALLS.map(({ name }) => name),
  );
});

it.each(CALLS)(
  "refuses a made-up call to $name, starting no worker and asking Actual nothing",
  async (call) => {
    const client = await connect(server.url, tokens.a);
    const asked = proxy.requests.length;
    const thrown = await refusal(() => client.callTool(call));
    expect((thrown as Error).message).toMatch(/not found|unknown/i);
    expect(proxy.requests).toHaveLength(asked);
    expect(
      logLines(server.stderr()).filter(({ event }) => event === "worker"),
    ).toEqual([]);
    await client.close();
  },
);
