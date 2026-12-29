// The demonstration on the website's home page, against the real tools. Its
// tool calls (website/demo/) are made here in their order, over one invented
// budget that keeps what they change: each must be what its tool takes, and
// what is shown of its answer must be in the real one. Then every amount and
// day in the conversation (website/layouts/_partials/demo.html) must come from
// those calls.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { budgetFormatFromPrefs } from "../src/actual/format.js";
import type {
  BudgetMonth,
  CategoryGroup,
  Schedule,
  Transaction,
} from "../src/actual/index.js";
import { fakeEditor } from "../src/testing/fake-reader.js";
import { row } from "../src/testing/rows.js";
import { monthly, schedule } from "../src/testing/schedules.js";
import { budgetAccess, editAccess, toolsFor } from "../src/tools/index.js";

const WEBSITE = join(import.meta.dirname, "../website");
const FOLDER = join(WEBSITE, "demo");
const TODAY = "2026-12-22";

const CALLS = readdirSync(FOLDER)
  .filter((file) => file.endsWith(".sent.json"))
  .map((file) => file.replace(".sent.json", ""))
  .sort();
const read = (call: string, what: "sent" | "answer"): unknown =>
  JSON.parse(readFileSync(join(FOLDER, `${call}.${what}.json`), "utf8"));

const category = (id: string, name: string) => ({
  id,
  name,
  income: false,
  hidden: false,
});
const GROUPS: readonly CategoryGroup[] = [
  {
    ...category("spending", "Spending"),
    categories: [
      category("groceries", "Groceries"),
      category("holidays", "Holidays"),
      category("fun", "Fun"),
      category("eating-out", "Eating out"),
    ],
  },
];

/** The budget of the story, in cents, which the changes change. */
function budget() {
  const budgeted: Record<string, number> = {
    groceries: 45000,
    holidays: 20000,
    fun: 6000,
    "eating-out": 12000,
  };
  const spent = (date: string, categoryId: string, amount: number) =>
    row({ date, categoryId, amount: -amount, payeeId: "elsewhere" });
  const rows: Transaction[] = [
    spent("2026-12-18", "groceries", 35610),
    spent("2026-12-12", "eating-out", 8450),
    spent("2026-11-14", "eating-out", 13100),
    spent("2026-10-10", "eating-out", 9620),
    spent("2026-09-12", "eating-out", 11240),
  ];
  const accounts = [
    {
      id: "checking",
      name: "Checking",
      offBudget: false,
      closed: false,
      balance: 184210,
    },
  ];
  const payees = [
    { id: "market", name: "Corner Market", transferAccountId: null },
    { id: "elsewhere", name: "Elsewhere", transferAccountId: null },
  ];
  const bill = (name: string, nextDate: string, amount: number): Schedule =>
    schedule({
      id: name,
      name,
      amount: { kind: "exact", from: -amount, to: -amount },
      nextDate,
      recurrence: monthly(nextDate),
    });

  const budgetMonth = async (month: string): Promise<BudgetMonth> => {
    const categories = (GROUPS[0]?.categories ?? []).map((one) => {
      const activity = rows
        .filter(
          (each) => each.categoryId === one.id && each.date.startsWith(month),
        )
        .reduce((sum, { amount }) => sum + amount, 0);
      const now = budgeted[one.id] ?? 0;
      const carried = one.id === "groceries" ? 3250 : 0;
      return {
        ...one,
        budgeted: now,
        activity,
        balance: carried + now + activity,
        rollsOverOverspending: false,
      };
    });
    const sum = (key: "budgeted" | "activity" | "balance") =>
      categories.reduce((total, one) => total + one[key], 0);
    const all = { budgeted: sum("budgeted"), balance: sum("balance") };
    return {
      type: "envelope",
      month,
      income: 0,
      spent: sum("activity"),
      toBudget: 0,
      fromLastMonth: all.budgeted,
      lastMonthOverspent: 0,
      heldForNextMonth: 0,
      ...all,
      groups: [
        {
          ...category("spending", "Spending"),
          ...all,
          activity: sum("activity"),
          categories,
        },
      ],
    };
  };

  return fakeEditor({
    accounts: async () => accounts,
    accountTotals: async () => ({
      all: 184210,
      onBudget: 184210,
      offBudget: 0,
      closed: 0,
    }),
    categoryGroups: async () => GROUPS,
    payees: async () => payees,
    format: async () => budgetFormatFromPrefs({}),
    budgetMonths: async () => ["2026-09", "2026-10", "2026-11", "2026-12"],
    budgetMonth,
    schedules: async () => [
      bill("Internet", "2026-12-28", 4500),
      bill("Rent", "2027-01-01", 95000),
      bill("Gym", "2027-01-05", 3500),
    ],
    transactions: async ({ start = "", end = "9999", categoryId }) =>
      rows.filter(
        ({ date, categoryId: own }) =>
          date >= start &&
          date <= end &&
          (categoryId === undefined || own === categoryId),
      ),
    moveBudgeted: async ({ month, fromId, toId, amount, ...expected }) => {
      expect(expected).toEqual({
        fromBudgeted: budgeted[fromId],
        toBudgeted: budgeted[toId],
      });
      const before = await budgetMonth(month);
      budgeted[fromId] = (budgeted[fromId] ?? 0) - amount;
      budgeted[toId] = (budgeted[toId] ?? 0) + amount;
      return { changed: true, before, now: await budgetMonth(month) };
    },
    createTransaction: async ({
      payee,
      parts = [],
      fillFromRules,
      ...rest
    }) => {
      const payeeId = payee !== null && "id" in payee ? payee.id : null;
      const made = parts.map((part) =>
        row({
          ...rest,
          ...part,
          payeeId,
          parentId: rest.id,
          parentAmount: rest.amount,
        }),
      );
      rows.push(...made);
      return {
        transaction: row({ ...rest, payeeId, isSplit: true }),
        schedule: null,
        scheduleNotChecked: null,
        parts: made,
        changed: true,
      };
    },
  });
}

/** What is shown and isn't in the answer; a list may show some of its items. */
function notIn(answer: unknown, shown: unknown, at = "answer"): string[] {
  if (Array.isArray(shown)) {
    if (!Array.isArray(answer)) return [`${at} isn't a list`];
    if (shown.length === 0 && answer.length > 0) return [`${at} isn't empty`];
    let from = 0;
    return shown.flatMap((item, index) => {
      const found = answer.findIndex(
        (one, place) => place >= from && notIn(one, item).length === 0,
      );
      from = found + 1;
      return found === -1 ? [`${at}.${index}`] : [];
    });
  }
  if (typeof shown === "object" && shown !== null) {
    if (typeof answer !== "object" || answer === null) return [at];
    return Object.entries(shown).flatMap(([key, value]) =>
      notIn((answer as Record<string, unknown>)[key], value, `${at}.${key}`),
    );
  }
  return Object.is(answer, shown) ? [] : [at];
}

describe("the demonstration's tool calls", () => {
  it("are what the real tools take and answer, one after the other", async () => {
    const open = async () => editor;
    const editor = budget();
    const source = { open, openToEdit: open, dispose: () => undefined };
    const tools = toolsFor({
      budget: editAccess(source),
      log: { write: () => undefined },
    });
    expect(CALLS).toHaveLength(9);
    for (const call of CALLS) {
      const tool = tools.find(({ name }) => name === call.slice(3));
      if (tool === undefined) throw new Error(`${call}: there is no such tool`);
      const answer = await tool.run(tool.input.parse(read(call, "sent")), {
        budget: budgetAccess(source),
        today: () => TODAY,
      });
      expect(tool.output.safeParse(answer).error, call).toBeUndefined();
      expect(notIn(answer, read(call, "answer")), call).toEqual([]);
    }
  });
});

describe("the demonstration's words", () => {
  const html = readFileSync(
    join(WEBSITE, "layouts/_partials/demo.html"),
    "utf8",
  );
  /** Each side's turns, with the calls made in them. */
  const turns = html
    .split(/<li class="(?=app|person)/)
    .slice(1)
    .map((text) => ({
      text,
      calls: [...text.matchAll(/"demo-call\.html" "([^"]+)"/g)].map(
        ([, call = ""]) => call,
      ),
    }));
  const textOf = (calls: readonly string[]) =>
    calls
      .flatMap((call) => [read(call, "sent"), read(call, "answer")])
      .map((data) => JSON.stringify(data))
      .join("\n");

  it("make every call, in order", () => {
    expect(turns.flatMap(({ calls }) => calls)).toEqual(CALLS);
  });

  it.each(turns.map(({ text }, index) => [index, text] as const))(
    "say only amounts and days of a call: turn %i",
    (index, text) => {
      // Those made so far and, as it asks before a change, the next one.
      const made = turns.slice(0, index + 1).flatMap(({ calls }) => calls);
      const known = textOf(CALLS.slice(0, made.length + 1));
      for (const [amount] of text.matchAll(/\d[\d,]*\.\d\d/g)) {
        // No answer has what November left: "add up", below, checks it.
        if (amount === "32.50") continue;
        expect(known, amount).toMatch(new RegExp(`"-?${amount}"`));
      }
      for (const [, day = "", month] of text.matchAll(
        /(\d+) (December|January)/g,
      )) {
        const start = month === "December" ? "2026-12" : "2027-01";
        expect(known).toContain(`"${start}-${day.padStart(2, "0")}"`);
      }
    },
  );

  it("add up", () => {
    const cents = (amount: string) => Math.round(Number(amount) * 100);
    const tables = [...html.matchAll(/<table>.*?<\/table>/gs)].map(([table]) =>
      [...table.matchAll(/-?\d[\d,]*\.\d\d/g)].map(([amount]) =>
        cents(amount.replace(",", "")),
      ),
    );
    expect(tables).toHaveLength(2);
    for (const amounts of tables) {
      const total = amounts.at(-1);
      expect(amounts.slice(0, -1).reduce((sum, one) => sum + one, 0)).toBe(
        total,
      );
    }
  });

  it("draw each bar as long as its amount", () => {
    const bars = [...html.matchAll(/width:(\d+)%"><\/span>([\d.]+)/g)].map(
      ([, width, amount]) => ({ width: Number(width), amount: Number(amount) }),
    );
    expect(bars).toHaveLength(4);
    const most = Math.max(...bars.map(({ amount }) => amount));
    for (const { width, amount } of bars) {
      expect(width).toBe(Math.round((100 * amount) / most));
    }
  });
});
