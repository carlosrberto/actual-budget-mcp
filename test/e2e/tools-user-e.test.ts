// The tools on thousands of rows (test/seed/user-e.ts): totals cover
// every match, lists come a page at a time, and an answer stays small.

import { afterAll, beforeAll, expect, it } from "vitest";
import { MAX_CHARS } from "../../src/tools/answer-size.js";
import {
  type GetSpendingSummaryOutput,
  getSpendingSummary,
} from "../../src/tools/get-spending-summary.js";
import {
  type ListPayeesOutput,
  listPayees,
} from "../../src/tools/list-payees.js";
import {
  type SearchTransactionsOutput,
  searchTransactions,
} from "../../src/tools/search-transactions.js";
import { USER_E_EXPECTED } from "../seed/user-e.js";
import { context } from "./helpers.js";
import { type ToolRunner, toolRunner } from "./tools.js";

let tools: ToolRunner;

beforeAll(async () => {
  tools = await toolRunner(context().userE, "2026-12-15");
});

afterAll(async () => {
  await tools.stop();
});

it("search_transactions totals every match and lists one page", async () => {
  const answer = await tools.run<SearchTransactionsOutput>(searchTransactions, {
    category: "Things",
  });
  expect(answer.totals).toMatchObject({
    count: USER_E_EXPECTED.rows,
    net: { cents: USER_E_EXPECTED.total },
  });
  expect(answer.transactions).toHaveLength(50);
  expect(answer.nextOffset).toBe(50);
  const last = await tools.run<SearchTransactionsOutput>(searchTransactions, {
    category: "Things",
    offset: 3990,
  });
  expect(last.transactions).toHaveLength(10);
  expect(last.nextOffset).toBeNull();
});

it("get_spending_summary cuts its lines, never its total", async () => {
  const answer = await tools.run<GetSpendingSummaryOutput>(getSpendingSummary, {
    start: "2025-01-01",
    end: "2025-12-31",
    groupBy: "payee",
  });
  expect(answer.total.cents).toBe(USER_E_EXPECTED.total);
  expect(answer.lines).toHaveLength(100);
  const unlisted = answer.leftOut.find(
    (l) => l.what === "lines past the limit",
  );
  expect(unlisted?.count).toBe(USER_E_EXPECTED.payees - 100);
  expect(
    answer.lines.reduce((sum, line) => sum + line.amount.cents, 0) +
      (unlisted?.amount?.cents ?? 0),
  ).toBe(USER_E_EXPECTED.total);

  const one = await tools.run<SearchTransactionsOutput>(searchTransactions, {
    payee: "Shop 007",
  });
  expect(one.totals).toMatchObject({
    count: USER_E_EXPECTED.shop007.count,
    net: { cents: USER_E_EXPECTED.shop007.total },
  });
});

// Claude Code saves an answer of over 50,000 characters to a file
// instead of giving it to the model (its docs, "MCP output limits and
// warnings"); half of that leaves room for longer names and notes.
it.each([
  [searchTransactions, { limit: 100 }],
  [
    getSpendingSummary,
    { start: "2025-01-01", end: "2025-12-31", groupBy: "payee", limit: 200 },
  ],
  [listPayees, { limit: 200 }],
])("%#: the largest page stays small", async (tool, args) => {
  const answer = JSON.stringify(await tools.run(tool, args));
  expect(answer.length).toBeGreaterThan(5_000);
  expect(answer.length).toBeLessThan(30_000);
  const { limit } = args;
  expect(tool.input.safeParse({ ...args, limit: limit + 1 }).success).toBe(
    false,
  );
});

it("get_spending_summary by month stays readable, and keeps its total", async () => {
  const answer = await tools.run<GetSpendingSummaryOutput>(getSpendingSummary, {
    start: "2025-01-01",
    end: "2025-12-31",
    groupBy: "payee",
    byMonth: true,
    limit: 200,
  });
  expect(JSON.stringify(answer).length).toBeLessThanOrEqual(MAX_CHARS);
  expect(answer.total.cents).toBe(USER_E_EXPECTED.total);
  const unlisted = answer.leftOut.find(
    (l) => l.what === "lines past the limit",
  );
  expect(answer.lines.length + (unlisted?.count ?? 0)).toBe(
    USER_E_EXPECTED.payees,
  );
  expect(
    answer.months?.reduce((sum, month) => sum + month.amount.cents, 0),
  ).toBe(USER_E_EXPECTED.total);
});

it("list_payees gives every one once, page by page", async () => {
  const names: string[] = [];
  let offset: number | null = 0;
  while (offset !== null) {
    const page: ListPayeesOutput = await tools.run(listPayees, {
      search: "shop",
      limit: 200,
      offset,
    });
    expect(page.total).toBe(USER_E_EXPECTED.payees);
    names.push(...page.payees.map((payee) => payee.name));
    offset = page.nextOffset;
  }
  expect(new Set(names).size).toBe(USER_E_EXPECTED.payees);
  expect(names).toHaveLength(USER_E_EXPECTED.payees);
});
