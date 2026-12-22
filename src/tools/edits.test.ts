// update_transaction and delete_transaction over a fake budget: what the
// arguments become, what the answers say, and what the log keeps of what
// was there. What is refused for the row itself is the adapter's
// (src/actual/edit-rules.test.ts).

import { describe, expect, it } from "vitest";
import { ActualError } from "../actual/errors.js";
import type { TransactionFields } from "../actual/index.js";
import { PAYEE_ID, ROW_ID, setup } from "../testing/change-tool.js";
import { row } from "../testing/rows.js";
import { deleteTransaction } from "./delete-transaction.js";
import { updateTransaction } from "./update-transaction.js";

const CURRENT = {
  account: "account checking",
  date: "2026-12-01",
  amountCents: -1250,
  payee: "Corner Market",
  category: "Food",
  notes: "bread",
};
const STATE = {
  accountId: "checking",
  date: "2026-12-01",
  amount: -1250,
  payeeId: "p1",
  categoryId: "food",
  notes: "bread",
};
const DELETE = { transactionId: ROW_ID, current: CURRENT };
const change = (changes: Record<string, unknown>) => ({ ...DELETE, changes });

describe("update_transaction", () => {
  it.each<[string, Record<string, unknown>, TransactionFields]>([
    ["the account", { account: "Account card" }, { accountId: "card" }],
    ["the day", { date: "2026-12-02" }, { date: "2026-12-02" }],
    ["the amount", { amount: "7.5", direction: "in" }, { amount: 750 }],
    ["the payee", { payee: "café olé" }, { payee: { id: "p2" } }],
    ["the payee, to none", { payee: null }, { payee: null }],
    [
      "the payee, to a new one",
      { newPayee: " Book Shop " },
      { payee: { newName: "Book Shop" } },
    ],
    ["the notes", { notes: "milk" }, { notes: "milk" }],
    ["the notes, to none", { notes: null }, { notes: null }],
  ])("asks to change %s, and nothing else", async (_, changes, to) => {
    const { call, updated } = setup(updateTransaction);
    await call(change(changes));
    expect(updated).toEqual([{ transactionId: ROW_ID, current: STATE, to }]);
  });

  it("answers the transaction as it was and as it is, a payee it made named", async () => {
    const { call } = setup(updateTransaction);
    expect(await call(change({ newPayee: "Book Shop" }))).toMatchObject({
      changed: true,
      previous: {
        payee: "Corner Market",
        amount: { cents: -1250 },
        category: "Food",
        notes: "bread",
      },
      transaction: { payee: "Book Shop", notes: "bread" },
    });
  });

  it.each<[string, Record<string, unknown>, RegExp]>([
    ["nothing to change", {}, /Say what to change/],
    ["an amount without its direction", { amount: "5" }, /together/],
    ["a direction without its amount", { direction: "in" }, /together/],
    ["both payees", { payee: "p1", newPayee: "Shop" }, /not both/],
    ["no payee and a new one", { payee: null, newPayee: "Shop" }, /not both/],
    ["a mistyped year", { date: "0206-12-01" }, /the year/],
  ])("refuses %s, without opening the budget", async (_, changes, said) => {
    const { refused, opened } = setup(updateTransaction);
    expect((await refused(change(changes))).message).toMatch(said);
    expect(opened()).toBe(0);
  });

  it("refuses an amount of 0, and a name that matches nothing", async () => {
    const { refused, updated } = setup(updateTransaction);
    const codes = [
      { amount: "0", direction: "out" },
      { account: "Savings" },
      { payee: "Nobody" },
    ].map(async (changes) => (await refused(change(changes))).code);
    expect(await Promise.all(codes)).toEqual([
      "invalid-request",
      "not-found",
      "not-found",
    ]);
    expect(updated).toEqual([]);
  });

  it("doesn't take a category, a cleared state or a field it doesn't know", () => {
    const { accepts } = setup(updateTransaction);
    expect(accepts(change({ notes: "x" }))).toBe(true);
    for (const field of ["category", "cleared", "reconciled", "splits"]) {
      expect(accepts(change({ notes: "x", [field]: null }))).toBe(false);
    }
  });

  it("logs the ids it replaced, and nothing for a repeat", async () => {
    const { call, logged } = setup(updateTransaction);
    await call(change({ account: "Account card", newPayee: "Book Shop" }));
    await call(change({ notes: "milk", amount: "1", direction: "in" }));
    const line = {
      level: "info",
      event: "write",
      tool: "update_transaction",
      outcome: "ok",
    };
    expect(logged).toMatchObject([
      { ...line, ids: [ROW_ID, PAYEE_ID] },
      { ...line, ids: [ROW_ID] },
    ]);
    // These ids aren't UUIDs, so the log has their hashes.
    expect(Object.keys(logged[0]?.before ?? {})).toEqual(["account", "payee"]);
    expect(logged[1]).not.toHaveProperty("before");
    expect(JSON.stringify(logged)).not.toMatch(/milk|bread|1250|Market/);

    const same = row({ id: ROW_ID });
    const repeat = setup(updateTransaction, {
      updateTransaction: async () => ({
        transaction: same,
        previous: same,
        changed: false,
      }),
    });
    expect(await repeat.call(change({ notes: "x" }))).toMatchObject({
      changed: false,
    });
    expect(repeat.logged).toEqual([]);
  });

  it("logs no payee as made when the transaction had one of that name", async () => {
    const { call, logged } = setup(updateTransaction, {
      updateTransaction: async () => {
        const previous = row({ id: ROW_ID, payeeId: PAYEE_ID });
        const transaction = { ...previous, notes: "milk" };
        return { previous, transaction, changed: true };
      },
    });
    await call(change({ newPayee: "Book Shop", notes: "milk" }));
    expect(logged).toMatchObject([{ ids: [ROW_ID] }]);
    expect(logged[0]?.ids).toHaveLength(1);
  });
});

describe("delete_transaction", () => {
  it("says what it believes is there, and answers what it was", async () => {
    const { call, deleted } = setup(deleteTransaction);
    expect(await call(DELETE)).toMatchObject({
      deleted: true,
      transaction: {
        id: ROW_ID,
        date: "2026-12-01",
        amount: { cents: -1250 },
        account: "Account checking",
        payee: "Corner Market",
        category: "Food",
        notes: "bread",
      },
    });
    expect(deleted).toEqual([{ transactionId: ROW_ID, current: STATE }]);
  });

  it("says when it was deleted already, and logs nothing", async () => {
    const { call, logged } = setup(deleteTransaction, {
      deleteTransaction: async () => ({ previous: null }),
    });
    expect(await call(DELETE)).toMatchObject({
      deleted: false,
      transaction: null,
    });
    expect(logged).toEqual([]);
  });

  it("logs the ids of what was there, and warns of one not confirmed", async () => {
    const uuid = "0b2d6c1e-6f0a-4c39-9d5e-2f6f2a3b4c5e";
    const { call, logged } = setup(deleteTransaction, {
      deleteTransaction: async () => ({
        previous: row({ id: ROW_ID, accountId: uuid, notes: "bread" }),
      }),
    });
    await call(DELETE);
    expect(logged).toEqual([
      {
        level: "info",
        event: "write",
        tool: "delete_transaction",
        outcome: "ok",
        ids: [ROW_ID],
        before: { account: uuid },
      },
    ]);
    // Not a UUID, as an importer may give: any text, so only its hash.
    const odd = setup(deleteTransaction, {
      deleteTransaction: async () => ({
        previous: row({
          id: ROW_ID,
          accountId: "my bank",
          payeeId: "a person",
          categoryId: "a secret",
        }),
      }),
    });
    await odd.call(DELETE);
    const hash = expect.stringMatching(/^sha256:[0-9a-f]{64}$/);
    expect(odd.logged[0]?.before).toEqual({
      account: hash,
      payee: hash,
      category: hash,
    });
    const cut = setup(deleteTransaction, {
      deleteTransaction: () =>
        Promise.reject(new ActualError("write-unconfirmed")),
    });
    await cut.refused(DELETE);
    expect(cut.logged).toMatchObject([
      { level: "warn", code: "write-unconfirmed", ids: [ROW_ID] },
    ]);
  });
});

describe("`current`", () => {
  it.each(Object.keys(CURRENT))("must say the %s", (field) => {
    const { [field as keyof typeof CURRENT]: _, ...rest } = CURRENT;
    const removal = { ...DELETE, current: rest };
    expect(setup(deleteTransaction).accepts(removal)).toBe(false);
    expect(
      setup(updateTransaction).accepts({ ...removal, changes: { notes: "x" } }),
    ).toBe(false);
  });

  it("takes null for none, and refuses a name that matches nothing", async () => {
    const { call, refused, deleted } = setup(deleteTransaction);
    const none = { payee: null, category: null, notes: null };
    await call({ ...DELETE, current: { ...CURRENT, ...none } });
    expect(deleted[0]?.current).toMatchObject({
      payeeId: null,
      categoryId: null,
      notes: null,
    });
    // Exactly as they are: spaces are part of them.
    const spaced = { ...CURRENT, notes: " two\n" };
    await call({ ...DELETE, current: spaced });
    expect(deleted.pop()?.current.notes).toBe(" two\n");
    const wrong = { ...DELETE, current: { ...CURRENT, payee: "Nobody" } };
    expect((await refused(wrong)).code).toBe("not-found");
    expect(deleted).toHaveLength(1);
  });
});
