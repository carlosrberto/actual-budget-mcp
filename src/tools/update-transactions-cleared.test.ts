// update_transactions_cleared over a fake budget: what the arguments become,
// what the answer says of each, and the one line in the log. What is refused
// for the rows themselves is the adapter's (src/actual/cleared-rules.test.ts).

import { expect, it } from "vitest";
import { MAX_CLEARED } from "../actual/cleared-rules.js";
import { ActualError } from "../actual/errors.js";
import { ROW_ID, setup } from "../testing/change-tool.js";
import { row } from "../testing/rows.js";
import { updateTransactionsCleared } from "./update-transactions-cleared.js";

const OTHER = ROW_ID.replace("7c", "8c");
const target = (transactionId: string) => ({
  transactionId,
  date: "2026-12-01",
  amountCents: -1250,
});
const ASKED = { cleared: false, transactions: [target(ROW_ID), target(OTHER)] };

it("asks for all of them in one change, and answers each as it is", async () => {
  const { call, marked, opened } = setup(updateTransactionsCleared);
  expect(await call(ASKED)).toMatchObject({
    changedCount: 2,
    transactions: [
      { changed: true, transaction: { id: ROW_ID, cleared: false } },
      { changed: true, transaction: { id: OTHER, cleared: false } },
    ],
  });
  const state = { date: "2026-12-01", amount: -1250 };
  expect(marked).toEqual([
    {
      cleared: false,
      transactions: [
        { transactionId: ROW_ID, ...state },
        { transactionId: OTHER, ...state },
      ],
    },
  ]);
  expect(opened()).toBe(1);
});

it("says which it changed, and logs the ids of those alone, in one line", async () => {
  const answering = (...changed: boolean[]) =>
    setup(updateTransactionsCleared, {
      setCleared: async () =>
        changed.map((item, index) => ({
          transaction: row({ id: index === 0 ? ROW_ID : OTHER }),
          changed: item,
        })),
    });
  const some = answering(false, true);
  expect(await some.call(ASKED)).toMatchObject({
    changedCount: 1,
    transactions: [{ changed: false }, { changed: true }],
  });
  expect(some.logged).toEqual([
    {
      level: "info",
      event: "write",
      tool: "update_transactions_cleared",
      outcome: "ok",
      ids: [OTHER],
    },
  ]);
  const none = answering(false, false);
  expect(await none.call(ASKED)).toMatchObject({ changedCount: 0 });
  expect(none.logged).toEqual([]);
});

it("logs every id asked for when nobody knows whether it was saved", async () => {
  const { refused, logged } = setup(updateTransactionsCleared, {
    setCleared: () => Promise.reject(new ActualError("write-unconfirmed")),
  });
  await refused({ ...ASKED, transactions: [target(ROW_ID), target("x")] });
  expect(logged).toMatchObject([
    { code: "write-unconfirmed", ids: [ROW_ID, "not-a-uuid"] },
  ]);
});

it("refuses the same transaction twice, without opening the budget", async () => {
  const { refused, opened } = setup(updateTransactionsCleared);
  const twice = { ...ASKED, transactions: [target(ROW_ID), target(ROW_ID)] };
  expect((await refused(twice)).message).toContain("transactions[1]");
  expect(opened()).toBe(0);
});

it("takes one to a page of them, each with its day and amount", () => {
  const { accepts } = setup(updateTransactionsCleared);
  const many = (count: number) => ({
    ...ASKED,
    transactions: Array.from({ length: count }, (_, i) => target(`t${i}`)),
  });
  expect(accepts(many(1))).toBe(true);
  expect(accepts(many(MAX_CLEARED))).toBe(true);
  expect(accepts(many(0))).toBe(false);
  expect(accepts(many(MAX_CLEARED + 1))).toBe(false);
  expect(accepts({ transactions: [target(ROW_ID)] })).toBe(false);
  for (const field of Object.keys(target(ROW_ID))) {
    const partial = { ...target(ROW_ID), [field]: undefined };
    expect(accepts({ ...ASKED, transactions: [partial] })).toBe(false);
  }
  const more = { ...target(ROW_ID), reconciled: true };
  expect(accepts({ ...ASKED, transactions: [more] })).toBe(false);
});
