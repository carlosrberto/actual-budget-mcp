// What marking several transactions is refused for, over plain data: one
// refused refuses them all, and each is named by its place (decision 0033).

import { describe, expect, it } from "vitest";
import { ACCOUNTS } from "../testing/budget.js";
import { row } from "../testing/rows.js";
import {
  checkCleared,
  checkList,
  type FoundRow,
  MAX_CLEARED,
  MAX_CLEARED_REASON,
  REFUSALS,
  rowsToMark,
} from "./cleared-rules.js";
import type { ActualError } from "./errors.js";
import type { ClearedTarget, Transaction } from "./types.js";
import type { BudgetParts } from "./write-rules.js";

const BUDGET: BudgetParts = {
  accounts: ACCOUNTS,
  categoryIds: new Set(),
  payees: [],
};
const DAY = "2026-12-01";

/** A row found, and the call's word for it, which `wrong` makes stale. */
interface Case {
  readonly found: FoundRow;
  readonly asked: ClearedTarget;
}
function there(
  change: Partial<Transaction> = {},
  parts: readonly Transaction[] = [],
  wrong: Partial<ClearedTarget> = {},
): Case {
  const transaction = row({
    date: DAY,
    amount: -1250,
    isSplit: parts.length > 0,
    ...change,
  });
  const { id, date, amount } = transaction;
  return {
    found: { transaction, parts },
    asked: { transactionId: id, date, amount, ...wrong },
  };
}
const missing = (gone: "deleted" | "unknown"): Case => ({
  found: { gone },
  asked: { transactionId: gone, date: DAY, amount: -1 },
});

const check = (cleared: boolean, ...cases: Case[]) =>
  checkCleared(
    { cleared, transactions: cases.map(({ asked }) => asked) },
    cases.map(({ found }) => found),
    BUDGET,
  );

function refusal(run: () => void): ActualError {
  try {
    run();
  } catch (thrown) {
    return thrown as ActualError;
  }
  throw new Error("expected a refusal");
}

describe("the list", () => {
  const list = (count: number) => ({
    transactions: Array.from({ length: count }, (_, index) => ({
      transactionId: `t${index}`,
      date: DAY,
      amount: -1,
    })),
  });

  it(`has 1 to ${MAX_CLEARED} transactions`, () => {
    for (const count of [1, MAX_CLEARED]) checkList(list(count));
    for (const count of [0, MAX_CLEARED + 1]) {
      expect(refusal(() => checkList(list(count))).code).toBe(
        "invalid-request",
      );
    }
  });

  it("has each once, and says which isn't", () => {
    const { transactions } = list(3);
    const twice = [...transactions, ...transactions.slice(1, 2)];
    expect(refusal(() => checkList({ transactions: twice })).message).toContain(
      "transactions[3] has the id of an earlier one",
    );
  });
});

describe("one that can be marked", () => {
  it.each<[string, Partial<Transaction>]>([
    ["a plain one", {}],
    ["one off budget", { accountId: "pension" }],
    ["a side of a transfer", { transferId: "o", transferAccountId: "card" }],
    ["a starting balance", { startingBalance: true }],
  ])("is %s", (_, change) => {
    check(true, there({ ...change, cleared: false }));
    check(false, there({ ...change, cleared: true }));
  });

  it("is so already, though reconciled or in a closed account", () => {
    check(true, there({ cleared: true, reconciled: true }));
    check(true, there({ cleared: true, accountId: "old" }));
  });
});

describe("one that can't", () => {
  const cases: [string, string, Case, RegExp][] = [
    ["unknown", "not-found", missing("unknown"), /no transaction has that id/],
    ["deleted", "not-found", missing("deleted"), /it was deleted/],
    [
      "a part of a split",
      "invalid-request",
      there({ parentId: "whole" }),
      /a part of a split/,
    ],
    [
      "of another day",
      "changed-since",
      there({}, [], { date: "2026-12-02" }),
      /its day or amount/,
    ],
    [
      "of another amount",
      "changed-since",
      there({}, [], { amount: 1250 }),
      /its day or amount/,
    ],
    [
      "a split given with the amount of a part",
      "invalid-request",
      there({}, [row({ amount: -1000 })], { amount: -1000 }),
      /the whole's, which search_transactions has as `split.amount`.*show it to the person/,
    ],
    [
      "reconciled",
      "invalid-request",
      there({ reconciled: true }),
      /it is reconciled/,
    ],
    [
      "a split with a reconciled part",
      "invalid-request",
      there({}, [row({ reconciled: true })]),
      /it is reconciled/,
    ],
    [
      "in a closed account",
      "invalid-request",
      there({ accountId: "old" }),
      /its account is closed/,
    ],
  ];

  it.each(cases)("is %s: none is changed", (_, code, wrong, why) => {
    const refused = refusal(() => check(false, there(), wrong, there()));
    expect(refused.code).toBe(code);
    expect(refused.message).toMatch(why);
    expect(refused.message).toContain("None of them was changed.");
    expect(refused.message).toContain("transactions[1]: ");
  });

  it("is of another day or amount, or a part, though it is so already", () => {
    // Else a wrong id would be answered as done.
    const wrong = there({ cleared: true }, [], { amount: 1 });
    expect(refusal(() => check(true, wrong)).code).toBe("changed-since");
    const part = there({ cleared: true, parentId: "whole" });
    expect(refusal(() => check(true, part)).message).toMatch(/a part of/);
  });

  it("says no amount, day or id of what is there", () => {
    const wrong = there({ id: "secret" }, [row({})], { amount: -987 });
    const { message } = refusal(() => check(false, wrong));
    expect(message).not.toMatch(/987|1250|secret|2026/);
  });

  it("is named with all the others, those of one reason together", () => {
    const refused = refusal(() =>
      check(
        false,
        missing("unknown"),
        there(),
        there({ reconciled: true }),
        missing("unknown"),
      ),
    );
    expect(refused.code).toBe("invalid-request");
    expect(refused.reason).toBe(
      "None of them was changed. transactions[0], [3]: no transaction has that id. transactions[2]: it is reconciled: the person can unlock it in Actual first.",
    );
  });

  it("fits in what a worker's refusal may say, however many there are", () => {
    const wrong = cases.map(([, , item]) => item);
    const many = Array.from(
      { length: MAX_CLEARED },
      (_, index) => wrong[index % wrong.length] as Case,
    );
    const { reason = "" } = refusal(() => check(false, ...many));
    // The longest there is: every place, and every reason.
    for (const index of many.keys()) expect(reason).toContain(`[${index}]`);
    for (const { why } of Object.values(REFUSALS)) {
      expect(reason).toContain(why);
    }
    expect(reason.length).toBeLessThanOrEqual(MAX_CLEARED_REASON);
  });
});

describe("the rows to mark", () => {
  const ids = ({ found }: Case, cleared: boolean) => rowsToMark(found, cleared);

  it("are those not so already", () => {
    expect(ids(there({ id: "t", cleared: true }), false)).toEqual(["t"]);
    expect(ids(there({ id: "t", cleared: true }), true)).toEqual([]);
  });

  it("are a split's whole and parts, one that disagrees alone too", () => {
    const parts = [
      row({ id: "p1", cleared: false }),
      row({ id: "p2", cleared: true }),
    ];
    const split = there({ id: "t", cleared: true }, parts);
    expect(ids(split, true)).toEqual(["p1"]);
    expect(ids(split, false)).toEqual(["t", "p2"]);
  });
});
