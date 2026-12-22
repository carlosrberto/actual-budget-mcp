// create_transfer over a fake budget: what the arguments become, and the
// likely duplicate on either account. That both sides land, linked, is
// tested end to end (test/e2e/writes-user-f.test.ts).

import { describe, expect, it } from "vitest";
import { ActualError } from "../actual/errors.js";
import type { Transaction, TransactionRange } from "../actual/index.js";
import { KEY, setup } from "../testing/change-tool.js";
import { row } from "../testing/rows.js";
import { createTransfer } from "./create-transfer.js";
import { idFor } from "./request-key.js";

const FROM = idFor("create_transfer from", KEY);
const TO = idFor("create_transfer to", KEY);
const ASKED = {
  from: "account checking",
  to: "Account card",
  date: "2026-12-20",
  amount: "50",
  requestKey: KEY,
};

describe("create_transfer", () => {
  it("finds the accounts, and answers and logs both sides", async () => {
    const { call, transferred, logged } = setup(createTransfer);
    expect(await call({ ...ASKED, notes: "for December" })).toMatchObject({
      created: true,
      from: {
        id: FROM,
        account: "Account checking",
        transferTo: "Account card",
        amount: { cents: -5000 },
      },
      to: { id: TO, account: "Account card", amount: { cents: 5000 } },
    });
    expect(transferred).toEqual([
      {
        fromId: FROM,
        toId: TO,
        fromAccountId: "checking",
        toAccountId: "card",
        date: "2026-12-20",
        amount: 5000,
        categoryId: null,
        notes: "for December",
        cleared: false,
      },
    ]);
    expect(FROM).not.toBe(TO);
    expect(logged).toEqual([
      {
        level: "info",
        event: "write",
        tool: "create_transfer",
        outcome: "ok",
        ids: [FROM, TO],
      },
    ]);
  });

  it("warns of one not confirmed with both sides", async () => {
    const { refused, logged } = setup(createTransfer, {
      createTransfer: () =>
        Promise.reject(new ActualError("write-unconfirmed")),
    });
    await refused(ASKED);
    expect(logged).toMatchObject([
      { level: "warn", code: "write-unconfirmed", ids: [FROM, TO] },
    ]);
  });

  it("says when its schedule couldn't be looked for, and logs why", async () => {
    const { call, logged } = setup(createTransfer, {
      createTransfer: async ({ fromId, toId }) => ({
        from: row({ id: fromId }),
        to: row({ id: toId }),
        changed: true,
        schedule: null,
        scheduleNotChecked: "split",
      }),
    });
    expect(await call(ASKED)).toMatchObject({ scheduleNotChecked: true });
    expect(logged).toMatchObject([{ scheduleNotChecked: "split" }]);
  });

  it("has a category when one is given", async () => {
    const { call, transferred } = setup(createTransfer);
    await call({ ...ASKED, to: "pension", category: "Food" });
    expect(transferred[0]).toMatchObject({
      toAccountId: "pension",
      categoryId: "food",
    });
  });

  it("refuses a far-off day before opening the budget", async () => {
    const { refused, opened } = setup(createTransfer);
    const { message } = await refused({ ...ASKED, date: "2016-12-20" });
    expect(message).toMatch(/the year/);
    expect(opened()).toBe(0);
  });

  it("takes no payee, no direction and no sign", () => {
    const { accepts } = setup(createTransfer);
    expect(accepts(ASKED)).toBe(true);
    expect(accepts({ ...ASKED, payee: "p1" })).toBe(false);
    expect(accepts({ ...ASKED, direction: "out" })).toBe(false);
    expect(accepts({ ...ASKED, amount: "-50" })).toBe(false);
  });

  describe("a likely duplicate", () => {
    /** Rows by account, as the budget has them that day. */
    const having = (rows: Record<string, Partial<Transaction>>) => ({
      transactions: async ({ accountId = "" }: TransactionRange) => {
        const found = rows[accountId];
        return found === undefined ? [] : [row({ id: "there-1", ...found })];
      },
    });

    it.each([
      ["leaves", { checking: { amount: -5000, payeeId: "p1" } }],
      ["enters", { card: { amount: 5000, payeeId: null } }],
    ])(
      "is refused on the account the money %s, whoever its payee is",
      async (_, rows) => {
        const { refused, call, transferred } = setup(
          createTransfer,
          having(rows),
        );
        const { code, message } = await refused(ASKED);
        expect(code).toBe("possible-duplicate");
        expect(message).toContain("the id there-1:");
        expect(transferred).toEqual([]);
        await call({ ...ASKED, allowDuplicate: true });
        expect(transferred).toHaveLength(1);
      },
    );

    it("isn't one that goes the other way, nor a repeat", async () => {
      for (const rows of [
        { checking: { amount: 5000 } },
        { card: { amount: -5000 } },
        { checking: { id: FROM, amount: -5000 }, card: { amount: 5000 } },
      ]) {
        const { call, transferred } = setup(createTransfer, having(rows));
        await call(ASKED);
        expect(transferred).toHaveLength(1);
      }
    });

    it("is looked for on that day, splits as one", async () => {
      const ranges: TransactionRange[] = [];
      const { call } = setup(createTransfer, {
        transactions: async (range) => {
          ranges.push(range);
          return [];
        },
      });
      await call(ASKED);
      const day = { start: "2026-12-20", end: "2026-12-20", whole: true };
      expect(ranges).toEqual([
        { ...day, accountId: "checking" },
        { ...day, accountId: "card" },
      ]);
    });
  });
});
