// The tools that add things up, on user C's envelope budget, as on
// 2026-12-15: every number against the answers worked out by hand next
// to the seed (test/seed/user-c.ts).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type GetBudgetMonthOutput,
  getBudgetMonth,
} from "../../src/tools/get-budget-month.js";
import {
  type GetCategoryTrendOutput,
  getCategoryTrend,
} from "../../src/tools/get-category-trend.js";
import {
  type GetNetWorthOutput,
  getNetWorth,
} from "../../src/tools/get-net-worth.js";
import {
  type GetSpendingSummaryOutput,
  getSpendingSummary,
} from "../../src/tools/get-spending-summary.js";
import {
  type ListBudgetMonthsOutput,
  listBudgetMonths,
} from "../../src/tools/list-budget-months.js";
import {
  type ListCategoriesOutput,
  listCategories,
} from "../../src/tools/list-categories.js";
import {
  type ListPayeesOutput,
  listPayees,
} from "../../src/tools/list-payees.js";
import {
  type SearchTransactionsOutput,
  searchTransactions,
} from "../../src/tools/search-transactions.js";
import { USER_C_EXPECTED, USER_C_TODAY } from "../seed/user-c.js";
import { context } from "./helpers.js";
import { type ToolRunner, toolRunner } from "./tools.js";

const { userC, userD } = context();

let tools: ToolRunner;

beforeAll(async () => {
  tools = await toolRunner(userC, USER_C_TODAY);
});

afterAll(async () => {
  await tools.stop();
});

const cents = (amount: { cents: number } | undefined) => amount?.cents;

it("reads one category's transactions, splits' parts with their split's notes too", async () => {
  await tools.budget.read(async (reader) => {
    const all = await reader.transactions({});
    const ids = new Set(all.flatMap(({ categoryId: id }) => id ?? []));
    expect(ids.size).toBeGreaterThan(1);
    expect(
      all.some((row) => row.parentNotes !== null && row.categoryId !== null),
    ).toBe(true);
    for (const categoryId of ids) {
      expect(await reader.transactions({ categoryId })).toEqual(
        all.filter((row) => row.categoryId === categoryId),
      );
    }
    const another = userD.categoryIds.food;
    if (another === undefined) throw new Error("no food category");
    await expect(
      reader.transactions({ categoryId: another }),
    ).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("get_budget_month", () => {
  it.each(Object.entries(USER_C_EXPECTED.budget))(
    "gives %s's totals",
    async (month, expected) => {
      const answer = await tools.run<GetBudgetMonthOutput>(getBudgetMonth, {
        month,
      });
      const { budgetType, ...totals } = answer.totals;
      expect(budgetType).toBe("envelope");
      expect(
        Object.fromEntries(
          Object.entries(totals).map(([name, amount]) => [name, amount.cents]),
        ),
      ).toEqual(expected);
    },
  );

  it("gives each category's budgeted, activity and balance", async () => {
    const answer = await tools.run<GetBudgetMonthOutput>(getBudgetMonth, {
      month: "2026-10",
      includeHidden: true,
    });
    const lines = answer.groups.flatMap((group) => group.categories);
    for (const [name, expected] of Object.entries(USER_C_EXPECTED.october)) {
      const line = lines.find((category) => category.name === name);
      expect(
        [line?.budgeted, line?.activity, line?.balance].map(cents),
        name,
      ).toEqual(expected);
    }
    // Income in a spending group: received, and nothing to budget.
    const cashback = lines.find((category) => category.name === "Cashback");
    expect(cashback).toMatchObject({ income: true, activity: { cents: 1500 } });
    expect(cashback).not.toHaveProperty("budgeted");
    expect(cashback).not.toHaveProperty("balance");
    expect(lines.find((c) => c.name === "Eating Out")).toMatchObject({
      rollsOverOverspending: true,
    });
    expect(answer.leftOut).toEqual([]);
  });

  it("leaves hidden ones out of the list, says so, and is this month by default", async () => {
    const answer = await tools.run<GetBudgetMonthOutput>(getBudgetMonth, {
      month: "2026-10",
    });
    const names = answer.groups.flatMap((group) => [
      group.name,
      ...group.categories.map((category) => category.name),
    ]);
    for (const hidden of ["Pets", "Clubs", "Old Things"])
      expect(names).not.toContain(hidden);
    expect(names).toContain("Nothing Yet");
    expect(answer.leftOut).toMatchObject([
      { what: "hidden categories", count: 2, amount: { cents: -5000 } },
    ]);
    const current = await tools.run<GetBudgetMonthOutput>(getBudgetMonth);
    expect(current.month).toBe("2026-12");
  });

  it("refuses a month the budget doesn't have", async () => {
    await expect(
      tools.run(getBudgetMonth, { month: "1999-01" }),
    ).rejects.toMatchObject({ code: "not-found" });
  });
});

describe("get_spending_summary", () => {
  const october = { start: "2026-10-01", end: "2026-10-31" };

  it("adds up October by category, and says what it left out", async () => {
    const answer = await tools.run<GetSpendingSummaryOutput>(
      getSpendingSummary,
      october,
    );
    const { total, lines, leftOut } = USER_C_EXPECTED.spendingOctober;
    expect(answer.total.cents).toBe(total);
    expect(answer.lines.map((l) => [l.name, l.amount.cents, l.count])).toEqual(
      lines,
    );
    expect(
      Object.fromEntries(
        answer.leftOut.map((l) => [l.what, [l.count, cents(l.amount)]]),
      ),
    ).toEqual(leftOut);
    const hidden = answer.lines.filter((l) => l.hidden).map((l) => l.name);
    expect(hidden).toEqual(["Clubs", "Pets"]);
  });

  it.each([
    ["category_group", ["Home", "Daily", "Old Things", null]],
    ["account", ["Checking", "Credit Card"]],
  ])("gives the same total by %s", async (groupBy, names) => {
    const answer = await tools.run<GetSpendingSummaryOutput>(
      getSpendingSummary,
      {
        ...october,
        groupBy,
      },
    );
    expect(answer.total.cents).toBe(USER_C_EXPECTED.spendingOctober.total);
    expect(answer.lines.map((line) => line.name)).toEqual(names);
    expect(answer.lines.reduce((sum, l) => sum + l.amount.cents, 0)).toBe(
      answer.total.cents,
    );
  });

  it("adds up by payee, refund taken off", async () => {
    const answer = await tools.run<GetSpendingSummaryOutput>(
      getSpendingSummary,
      {
        ...october,
        groupBy: "payee",
      },
    );
    // -4321 - 6000 + 2500
    expect(
      answer.lines.find((l) => l.name === "Corner Market")?.amount.cents,
    ).toBe(-7821);
  });

  it("shows a category that got more back than it spent, last", async () => {
    const answer = await tools.run<GetSpendingSummaryOutput>(
      getSpendingSummary,
      {
        start: "2027-03-01",
        end: "2027-03-31",
      },
    );
    // -333 + 900; the uncategorized 12345 is not taken off.
    expect(answer.total.cents).toBe(567);
    expect(answer.leftOut).toMatchObject([
      { what: "money in with no category", count: 1, amount: { cents: 12345 } },
    ]);
    expect(answer.lines.map((l) => [l.name, l.amount.cents])).toEqual([
      ["Groceries", -333],
      ["Eating Out", 900],
    ]);
  });

  it("answers some categories by month without an account, and says so", async () => {
    const { total, months, leftOut } = USER_C_EXPECTED.foodWithoutCard;
    const answer = await tools.run<GetSpendingSummaryOutput>(
      getSpendingSummary,
      {
        start: "2026-09-01",
        end: "2026-11-30",
        byMonth: true,
        category: ["Groceries", "Eating Out"],
        exclude: { account: "Credit Card" },
      },
    );
    expect(answer.total.cents).toBe(total);
    expect(answer.months?.map((m) => [m.month, m.amount.cents])).toEqual(
      months,
    );
    expect(
      answer.lines.map((l) => [
        l.name,
        l.months?.map((m) => [m.month, m.amount.cents]),
      ]),
    ).toEqual([
      [
        "Groceries",
        [
          ["2026-09", -9234],
          ["2026-10", -9321],
          ["2026-11", -9700],
        ],
      ],
      ["Eating Out", [["2026-10", -4600]]],
    ]);
    expect(answer.filters).toMatchObject({
      category: [{ name: "Groceries" }, { name: "Eating Out" }],
      exclude: {
        account: [{ id: userC.accountIds.card, name: "Credit Card" }],
      },
    });
    expect(
      answer.leftOut.map((l) => [l.what, [l.count, cents(l.amount)]]),
    ).toEqual([["spending the filters leave out", leftOut]]);
  });

  it("adds up, filtered and left out, to the unfiltered total", async () => {
    const answer = await tools.run<GetSpendingSummaryOutput>(
      getSpendingSummary,
      {
        ...october,
        exclude: { category: "Rent", categoryGroup: "Old Things" },
      },
    );
    // -165420 + 100000 + 3000
    expect(answer.total.cents).toBe(-62420);
    expect(
      Object.fromEntries(
        answer.leftOut.map((l) => [l.what, [l.count, cents(l.amount)]]),
      ),
    ).toEqual({
      "spending the filters leave out": [2, -103000],
      ...USER_C_EXPECTED.spendingOctober.leftOut,
    });
  });

  it("by month covers a year unless given days", async () => {
    const answer = await tools.run<GetSpendingSummaryOutput>(
      getSpendingSummary,
      { byMonth: true },
    );
    expect(answer.start).toBe("2026-01-01");
    expect(answer.months).toHaveLength(12);
    // -109234 - 165420 - 9700 - 5555
    expect(answer.total.cents).toBe(-289909);
  });

  it.each([
    ["a 30-day month's last day", "2026-11-30", "2026-11-30", -700],
    ["February's last day", "2027-02-01", "2027-02-28", -222],
    ["the whole current month, later days in", undefined, undefined, -5555],
  ])("counts %s", async (_, start, end, total) => {
    const answer = await tools.run<GetSpendingSummaryOutput>(
      getSpendingSummary,
      {
        ...(start === undefined ? {} : { start }),
        ...(end === undefined ? {} : { end }),
      },
    );
    expect(answer.total.cents).toBe(total);
  });
});

describe("search_transactions", () => {
  const search = (args: Record<string, unknown>) =>
    tools.run<SearchTransactionsOutput>(searchTransactions, args);
  const amounts = (answer: SearchTransactionsOutput) =>
    answer.transactions.map((row) => row.amount.cents);

  it("lists what Actual calls uncategorized, a split's part with its split", async () => {
    const answer = await search({ uncategorized: true });
    // Newest first: the deposit, the split's part, the transfer off
    // budget, the shop.
    expect(amounts(answer)).toEqual([12345, -2000, -25000, -999]);
    expect(answer.transactions[1]).toMatchObject({
      payee: "Big Box Store",
      split: { notes: "Weekend shop", amount: { cents: -7000 } },
    });
    expect(answer.transactions[2]).toMatchObject({
      transferTo: "Pension",
    });
  });

  it.each([
    ["a payee, accents and case aside", { text: "cafe ole" }, [-100, -4500]],
    ["notes", { text: "team" }, [-4500]],
    ["a split's own notes, in its parts", { text: "weekend" }, [-5000, -2000]],
    ["a category by name", { category: "eating out" }, [900, -100, -4500]],
    [
      "an account and direction",
      { account: "Credit Card", direction: "in" },
      [3500, 2500],
    ],
    [
      "a size",
      { minCents: 40000, maxCents: 99999, direction: "out" },
      [-40000],
    ],
    [
      "uncleared ones",
      { cleared: false, account: "Credit Card" },
      [-6000, 3500],
    ],
    [
      "several categories",
      { category: ["Eating Out", "Rent"] },
      [900, -100, -4500, -100000, -100000],
    ],
    ["a category group", { categoryGroup: "Old Things" }, [-3000]],
    [
      "a category outside an account",
      { category: "Groceries", exclude: { account: "Checking" } },
      [-6000, 2500],
    ],
    [
      "an account, all but a category",
      { account: "Credit Card", exclude: { category: "Groceries" } },
      [3500, -20000],
    ],
    [
      "uncategorized ones, all but a payee",
      { uncategorized: true, exclude: { payee: "Unknown Shop" } },
      [12345, -2000, -25000],
    ],
    [
      "days, both ends in",
      { start: "2027-02-28", end: "2027-03-01" },
      [-333, -222],
    ],
  ])("finds by %s", async (_, args, expected) => {
    const found = amounts(await search(args));
    expect(found.toSorted((a, b) => a - b)).toEqual(
      expected.toSorted((a, b) => a - b),
    );
  });

  it("totals every match, and pages through them all once", async () => {
    const whole = await search({ category: "Groceries" });
    // 2, 4, 2, 1, 1 and 1 rows: -9234 - 12821 - 9700 - 5555 - 222 - 333
    expect(whole.totals).toMatchObject({ count: 11, net: { cents: -37865 } });
    const ids: string[] = [];
    let offset: number | null = 0;
    while (offset !== null) {
      const page: SearchTransactionsOutput = await search({
        category: "Groceries",
        limit: 4,
        offset,
      });
      expect(page.totals).toEqual(whole.totals);
      ids.push(...page.transactions.map((row) => row.id));
      offset = page.nextOffset;
    }
    expect(ids).toEqual(whole.transactions.map((row) => row.id));
  });

  it("refuses a name nothing has, rather than finding nothing", async () => {
    await expect(search({ payee: "Nobody" })).rejects.toMatchObject({
      code: "not-found",
    });
    // Another person's, by id.
    for (const args of [
      { account: userD.accountIds.main },
      { category: userD.categoryIds.food },
      { payee: userD.payeeIds.Landlord },
    ]) {
      expect(Object.values(args)).not.toContain(undefined);
      for (const asked of [args, { exclude: args }]) {
        await expect(search(asked)).rejects.toMatchObject({
          code: "not-found",
        });
      }
    }
    await expect(
      tools.run(getCategoryTrend, { category: userD.categoryIds.food }),
    ).rejects.toMatchObject({ code: "not-found" });
    // Deleted, so no longer an account.
    await expect(search({ account: "Gone Bank" })).rejects.toMatchObject({
      code: "not-found",
    });
  });
});

describe("over months", () => {
  it("get_net_worth follows every account month by month", async () => {
    const answer = await tools.run<GetNetWorthOutput>(getNetWorth, {
      start: "2026-09",
    });
    expect(
      answer.months.map((m) => [
        m.month,
        m.assets.cents,
        m.debts.cents,
        m.netWorth.cents,
        m.change.cents,
      ]),
    ).toEqual(USER_C_EXPECTED.netWorth);
    // From nothing, before the budget's first day.
    expect(answer.change.cents).toBe(-1168409);
    expect(answer.accounts).toEqual({ counted: 4, offBudget: 2, closed: 0 });
  });

  it("get_net_worth gives each account's balance, which add up to it", async () => {
    const answer = await tools.run<GetNetWorthOutput>(getNetWorth, {
      start: "2026-09",
      byAccount: true,
    });
    const balances = answer.balances ?? [];
    expect(
      Object.fromEntries(
        balances.map((a) => [a.name, a.months.map((m) => m.balance.cents)]),
      ),
    ).toEqual(Object.fromEntries(USER_C_EXPECTED.balances));
    expect(
      answer.months.map((_, index) =>
        balances.reduce((s, a) => s + (a.months[index]?.balance.cents ?? 0), 0),
      ),
    ).toEqual(USER_C_EXPECTED.netWorth.map(([, , , netWorth]) => netWorth));
    expect(answer.leftOut).toEqual([]);
  });

  it("get_category_trend puts several categories side by side, each as when asked alone", async () => {
    const { eatingOut, together } = USER_C_EXPECTED.foodTrend;
    const start = "2026-09";
    const answer = await tools.run<GetCategoryTrendOutput>(getCategoryTrend, {
      category: ["Groceries", "Eating Out"],
      start,
    });
    const alone = await tools.run<GetCategoryTrendOutput>(getCategoryTrend, {
      category: "Groceries",
      start,
    });
    const { category, months, total, monthlyAverage } = alone;
    expect(answer.categories?.[0]).toEqual({
      ...category,
      months,
      total,
      monthlyAverage,
    });
    const second = answer.categories?.[1];
    expect(second?.months.map((m) => [m.month, m.activity.cents])).toEqual(
      eatingOut.months,
    );
    expect(second?.monthlyAverage?.amount.cents).toBe(eatingOut.monthlyAverage);
    expect(answer.months.map((m) => [m.month, m.activity.cents])).toEqual(
      together.months,
    );
    // 20000 + 3000; 7945 - 1600
    expect(answer.months[1]).toMatchObject({
      budgeted: { cents: 23000 },
      balance: { cents: 6345 },
    });
    expect(answer.total.cents).toBe(together.total);
    expect(answer.monthlyAverage?.amount.cents).toBe(together.monthlyAverage);
    expect(answer).not.toHaveProperty("category");
  });

  it("get_category_trend gives the budget page's own numbers", async () => {
    const { months, total, monthlyAverage } = USER_C_EXPECTED.groceriesTrend;
    const answer = await tools.run<GetCategoryTrendOutput>(getCategoryTrend, {
      category: "groceries",
      start: "2026-09",
    });
    expect(answer.months.map((m) => [m.month, m.activity.cents])).toEqual(
      months,
    );
    expect(answer.months[1]).toMatchObject({
      budgeted: { cents: 20000 },
      balance: { cents: 7945 },
    });
    expect(answer.total.cents).toBe(total);
    expect(answer.monthlyAverage?.amount.cents).toBe(monthlyAverage);
  });

  it("get_category_trend averages from the category's first transaction, not the budget's first month", async () => {
    // No `start`: the budget's own first three months come too, at zero.
    const answer = await tools.run<GetCategoryTrendOutput>(getCategoryTrend, {
      category: "Groceries",
    });
    expect(answer.months.map((m) => [m.month, m.activity.cents])).toEqual([
      ["2026-06", 0],
      ["2026-07", 0],
      ["2026-08", 0],
      ...USER_C_EXPECTED.groceriesTrend.months,
    ]);
    expect(answer.monthlyAverage).toMatchObject({
      amount: { cents: USER_C_EXPECTED.groceriesTrend.monthlyAverage },
      months: 3,
      from: "2026-09",
      to: "2026-11",
    });
    expect(answer.leftOut.map((l) => [l.what, l.count])).toEqual([
      ["months before the budget starts", 5],
      ["listed months not in the average", 3],
    ]);
  });

  it("list_budget_months says what the budget has, and starts where it starts", async () => {
    const answer = await tools.run<ListBudgetMonthsOutput>(listBudgetMonths);
    // Three months before the first transaction.
    expect(answer.first).toBe("2026-06");
    expect(answer.months.map((m) => m.month)).toEqual([
      "2026-06",
      "2026-07",
      "2026-08",
      "2026-09",
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
    // 2026-01 to 2026-05
    expect(answer.leftOut).toMatchObject([{ count: 5 }]);
    expect(answer.months[4]?.totals).toMatchObject({
      toBudget: { cents: USER_C_EXPECTED.budget["2026-10"].toBudget },
    });
  });
});

describe("the lists", () => {
  it("list_categories leaves hidden ones out, or marks them", async () => {
    const answer = await tools.run<ListCategoriesOutput>(listCategories);
    expect(answer.groups.map((group) => group.name)).toEqual([
      "Daily",
      "Home",
      "Nothing Yet",
      "Income",
    ]);
    expect(answer.leftOut.map((l) => [l.what, l.count])).toEqual([
      ["hidden groups", 1],
      ["hidden categories", 2],
    ]);
    const all = await tools.run<ListCategoriesOutput>(listCategories, {
      includeHidden: true,
    });
    const categories = all.groups.flatMap((group) => group.categories);
    expect(categories.filter((c) => c.hidden).map((c) => c.name)).toEqual([
      "Pets",
      "Clubs",
    ]);
    expect(categories.find((c) => c.name === "Cashback")?.income).toBe(true);
  });

  it("list_payees finds by part of a name, and leaves transfers out", async () => {
    const answer = await tools.run<ListPayeesOutput>(listPayees, {
      search: "cafe",
    });
    expect(answer.payees).toEqual([
      { id: userC.payeeIds["Café Olé"], name: "Café Olé" },
    ]);
    const pension = await tools.run<ListPayeesOutput>(listPayees, {
      search: "pension",
      includeTransfers: true,
    });
    expect(pension.payees).toMatchObject([
      { transferAccountId: userC.accountIds.pension },
    ]);
  });
});
