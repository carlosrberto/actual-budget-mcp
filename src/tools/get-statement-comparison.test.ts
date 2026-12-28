// The comparison of a statement over a fake budget: its arguments, the one
// read it makes, and the answer. How a line is matched is
// statement-match.test.ts's.

import { expect, it } from "vitest";
import { budgetFormatFromPrefs } from "../actual/format.js";
import type { Transaction, TransactionRange } from "../actual/index.js";
import { ACCOUNTS, PAYEES, USD } from "../testing/budget.js";
import { fakeReader } from "../testing/fake-reader.js";
import { row } from "../testing/rows.js";
import {
  type GetStatementComparisonOutput,
  getStatementComparison,
} from "./get-statement-comparison.js";

const tx = (id: string, date: string, amount: number, more = {}) =>
  row({ id, accountId: "checking", date, amount, ...more });

async function compare(
  args: Record<string, unknown>,
  rows: readonly Transaction[] = [],
  format = USD,
) {
  const asked: TransactionRange[] = [];
  const reader = fakeReader({
    accounts: async () => ACCOUNTS,
    format: async () => format,
    payees: async () => PAYEES,
    transactions: async (range) => {
      asked.push(range);
      return rows;
    },
  });
  const answer = await getStatementComparison.run(
    getStatementComparison.input.parse({ account: "checking", ...args }),
    { budget: { read: (use) => use(reader) }, today: () => "2026-12-22" },
  );
  const parsed = getStatementComparison.output.parse(answer);
  return { asked, answer: parsed as GetStatementComparisonOutput };
}

const refusal = (args: Record<string, unknown>, format = USD) =>
  compare(args, [], format).then(
    () => "answered",
    (thrown: Error) => thrown.message,
  );

it("reads the account a week around the period, a split as its whole", async () => {
  const { asked } = await compare({
    lines: [
      { date: "2026-11-20", amount: "-5" },
      { date: "2026-11-03", amount: "-5" },
    ],
  });
  expect(asked).toEqual([
    {
      accountId: "checking",
      start: "2026-10-27",
      end: "2026-11-27",
      whole: true,
    },
  ]);
});

it("answers each line by its place, with its day and amount beside it", async () => {
  const rows = [
    tx("late", "2026-11-09", -1250, { payeeId: "p1" }),
    tx("moved", "2026-11-12", -5000, {
      payeeId: "p3",
      transferAccountId: "card",
    }),
    tx("whole", "2026-11-14", -900, { isSplit: true, cleared: false }),
    tx("fare-1", "2026-11-20", -290),
    tx("fare-2", "2026-11-21", -290),
    tx("extra", "2026-11-25", -77, { reconciled: true }),
    tx("start", "2026-11-01", 100000, { startingBalance: true }),
    tx("next", "2026-12-03", -4000),
  ];
  const { answer } = await compare(
    {
      lines: [
        { date: "2026-11-04", amount: "-12.50" },
        { date: "2026-11-12", amount: "-50" },
        { date: "2026-11-14", amount: "-9" },
        { date: "2026-11-20", amount: "-2.90" },
        { date: "2026-11-21", amount: "-2.90" },
        { date: "2026-11-22", amount: "-3.10" },
        { date: "2026-11-28", amount: "-40" },
      ],
      start: "2026-11-01",
      end: "2026-11-30",
    },
    rows,
  );
  expect(answer).toEqual({
    currency: { code: "USD", symbol: "$", decimalPlaces: 2 },
    account: { id: "checking", name: "Account checking" },
    start: "2026-11-01",
    end: "2026-11-30",
    counts: {
      lines: 7,
      matched: 4,
      missing: 1,
      doubtful: 2,
      onlyInActual: 1,
    },
    matched: [
      {
        line: 0,
        date: "2026-11-04",
        amount: { cents: -1250, formatted: "-$12.50" },
        transaction: {
          id: "late",
          date: "2026-11-09",
          amountCents: -1250,
          payee: "Corner Market",
          cleared: true,
        },
      },
      expect.objectContaining({
        line: 1,
        transaction: expect.objectContaining({
          id: "moved",
          payee: null,
          transferTo: "Account card",
        }),
      }),
      expect.objectContaining({
        line: 2,
        transaction: expect.objectContaining({
          id: "whole",
          split: true,
          cleared: false,
        }),
      }),
      expect.objectContaining({
        line: 6,
        transaction: expect.objectContaining({
          id: "next",
          outsidePeriod: true,
        }),
      }),
    ],
    missing: [
      {
        line: 5,
        date: "2026-11-22",
        amount: { cents: -310, formatted: "-$3.10" },
      },
    ],
    doubtful: [
      {
        lines: [
          expect.objectContaining({ line: 3 }),
          expect.objectContaining({ line: 4 }),
        ],
        candidates: [
          expect.objectContaining({ id: "fare-1" }),
          expect.objectContaining({ id: "fare-2" }),
        ],
      },
    ],
    onlyInActual: [
      expect.objectContaining({ id: "extra", reconciled: true, payee: null }),
    ],
    matchedOutsidePeriod: 1,
    leftOut: [
      {
        what: "the account's starting balance",
        count: 1,
        why: expect.stringContaining("No line of a statement"),
      },
    ],
  });
});

it("says when the signs look the wrong way round", async () => {
  const rows = [tx("a", "2026-11-02", 1250), tx("b", "2026-11-03", 300)];
  const { answer } = await compare(
    {
      lines: [
        { date: "2026-11-02", amount: "-12.50" },
        { date: "2026-11-03", amount: "-3" },
      ],
    },
    rows,
  );
  expect(answer.signsLookReversed).toBe(true);
  expect(answer.counts.missing).toBe(2);
});

it("lists at most 100 only in Actual, and says how many more", async () => {
  const rows = Array.from({ length: 103 }, (_, index) =>
    tx(`r${index}`, "2026-11-15", -(index + 1)),
  );
  const { answer } = await compare(
    {
      lines: [{ date: "2026-11-15", amount: "-500" }],
      start: "2026-11-01",
      end: "2026-11-30",
    },
    rows,
  );
  expect(answer.onlyInActual).toHaveLength(100);
  expect(answer.counts.onlyInActual).toBe(103);
  expect(answer.leftOut).toEqual([
    expect.objectContaining({ what: "transactions only in Actual", count: 3 }),
  ]);
});

it.each([
  [{ start: "2026-11-30", end: "2026-11-01" }, "`start` is after `end`."],
  [{ start: "2025-11-01", end: "2026-11-30" }, "at most a year"],
  [{ start: "2026-11-05" }, "lines[1]: outside the days"],
  [{ end: "2026-11-04" }, "lines[0]: outside the days"],
])("refuses a period %j", async (period, message) => {
  const lines = [
    { date: "2026-11-05", amount: "-1" },
    { date: "2026-11-04", amount: "-1" },
  ];
  expect(await refusal({ lines, ...period })).toContain(message);
});

it("takes a whole year, and no more", async () => {
  const lines = [{ date: "2026-01-01", amount: "-1" }];
  expect(await refusal({ lines, start: "2026-01-01", end: "2026-12-31" })).toBe(
    "answered",
  );
});

it("refuses a line of 0, or with decimals the currency hasn't", async () => {
  const zero = [
    { date: "2026-11-05", amount: "-1" },
    { date: "2026-11-05", amount: "-0.00" },
    { date: "2026-11-06", amount: "0" },
  ];
  expect(await refusal({ lines: zero })).toBe(
    "lines[1, 2]: the amount is 0, which no bank line has.",
  );
  const JPY = budgetFormatFromPrefs({ defaultCurrencyCode: "JPY" });
  const yen = [
    { date: "2026-11-05", amount: "-1.50" },
    { date: "2026-11-05", amount: "0" },
  ];
  const both = await refusal({ lines: yen }, JPY);
  expect(both).toContain("lines[0]: ");
  expect(both).toContain("no decimals");
  expect(both).toContain("lines[1]: the amount is 0");
});

it("takes no description of a line, nor more than 100 lines", () => {
  const { input } = getStatementComparison;
  const line = { date: "2026-11-05", amount: "-1" };
  expect(
    input.safeParse({
      account: "checking",
      lines: [{ ...line, description: "Bakery" }],
    }).success,
  ).toBe(false);
  expect(
    input.safeParse({
      account: "checking",
      lines: Array.from({ length: 101 }, () => line),
    }).success,
  ).toBe(false);
  for (const amount of ["12,50", "$5", "+5", "1.234", 5]) {
    expect(
      input.safeParse({ account: "checking", lines: [{ ...line, amount }] })
        .success,
    ).toBe(false);
  }
});
