// User A's budget through the adapter, with their API key: the accounts and
// their balances, a month of transactions with a split and transfers,
// and the starting balances. The right answers are in seed/budgets.ts.

import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ActualError,
  type BudgetReader,
  type BudgetSource,
  createLocalBudgetSource,
} from "../../src/actual/index.js";
import { USER_A, USER_A_EXPECTED } from "../seed/budgets.js";
import { byName, connectionFor, context } from "./helpers.js";

it("runs Actual's library as a deployment does", () => {
  expect(process.env.NODE_ENV).toBe("production");
});

const { userA, userB } = context();
let source: BudgetSource;
let reader: BudgetReader;

beforeAll(async () => {
  source = createLocalBudgetSource(connectionFor(userA));
  reader = await source.open();
});

afterAll(async () => {
  await reader.close();
});

function accountId(key: string): string {
  const id = userA.accountIds[key];
  if (id === undefined) throw new Error(`no seeded account "${key}"`);
  return id;
}

describe("User A's accounts", () => {
  it("lists every account with its flags and balance in integer cents", async () => {
    expect(byName(await reader.accounts())).toEqual(USER_A_EXPECTED.accounts);
  });

  it("returns the ids the seed made, and none of user B's", async () => {
    const ids = (await reader.accounts()).map((account) => account.id).sort();
    expect(ids).toEqual(Object.values(userA.accountIds).sort());
    for (const id of Object.values(userB.accountIds))
      expect(ids).not.toContain(id);
  });
});

describe("User A's totals and format", () => {
  it("has the sidebar's totals, closed accounts apart", async () => {
    expect(await reader.accountTotals()).toEqual(USER_A_EXPECTED.totals);
  });

  it("reads how their budget writes amounts from its synced prefs", async () => {
    expect(await reader.format()).toEqual({
      currency: { code: "EUR", symbol: "€", decimalPlaces: 2 },
      numberFormat: "dot-comma",
      hideFraction: false,
      symbolPosition: "after",
      spaceBetweenAmountAndSymbol: true,
    });
  });
});

describe("User A's transactions", () => {
  it("reads a month of one account with the split's children, not its parent", async () => {
    const rows = await reader.transactions({
      accountId: accountId("checking"),
      start: "2026-10-01",
      end: "2026-10-31",
    });
    const amounts = rows.map((row) => row.amount).sort((a, b) => a - b);
    expect(amounts).toEqual(USER_A_EXPECTED.checkingOctober.amounts);
    expect(amounts.reduce((sum, amount) => sum + amount, 0)).toBe(
      USER_A_EXPECTED.checkingOctober.sum,
    );
    expect(
      rows.every((row) => row.date >= "2026-10-01" && row.date <= "2026-10-31"),
    ).toBe(true);

    const children = rows.filter((row) => row.parentId !== null);
    expect(children.map((row) => row.amount).sort((a, b) => a - b)).toEqual([
      -4500, -1500,
    ]);
    expect(new Set(children.map((row) => row.parentId)).size).toBe(1);
    expect(children.map((row) => row.categoryId).sort()).toEqual(
      [categoryId("household"), categoryId("dining")].sort(),
    );
  });

  it("has 8.115 and 1.005 as Actual scaled them", async () => {
    const rows = await reader.transactions({
      accountId: accountId("checking"),
      start: "2026-10-05",
      end: "2026-10-06",
    });
    expect(rows.map((row) => [row.date, row.amount]).sort()).toEqual([
      ["2026-10-05", -USER_A_EXPECTED.eight115],
      ["2026-10-06", -USER_A_EXPECTED.one005],
    ]);
  });

  it("has both sides of a transfer made with runTransfers, linked to each other", async () => {
    const out = await reader.transactions({
      accountId: accountId("checking"),
      start: "2026-10-12",
      end: "2026-10-12",
    });
    const into = await reader.transactions({
      accountId: accountId("savings"),
      start: "2026-10-12",
      end: "2026-10-12",
    });
    expect(out).toHaveLength(1);
    expect(into).toHaveLength(1);
    const [from, to] = [out[0], into[0]];
    expect(from?.amount).toBe(-50000);
    expect(to?.amount).toBe(50000);
    expect(from?.transferId).toBe(to?.id);
    expect(to?.transferId).toBe(from?.id);
    // Between two on-budget accounts a transfer has no category.
    expect(from?.categoryId).toBeNull();
    expect(to?.categoryId).toBeNull();
  });

  it("keeps the category of a transfer into an off-budget account", async () => {
    const rows = await reader.transactions({
      accountId: accountId("checking"),
      start: "2026-11-02",
      end: "2026-11-02",
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.amount).toBe(-100000);
    expect(rows[0]?.transferId).not.toBeNull();
    expect(rows[0]?.categoryId).toBe(categoryId("investments"));
  });

  it("has one starting balance row per account, on its seeded date", async () => {
    const rows = await reader.transactions({
      start: "2026-09-01",
      end: "2026-09-01",
    });
    const starting = rows.filter((row) => row.startingBalance);
    const expected = USER_A.accounts
      .map((account) => ({
        accountId: accountId(account.key),
        amount: account.startingBalance.amount,
      }))
      .sort((a, b) => a.accountId.localeCompare(b.accountId));
    expect(
      starting
        .map(({ accountId: id, amount }) => ({ accountId: id, amount }))
        .sort((a, b) => a.accountId.localeCompare(b.accountId)),
    ).toEqual(expected);
  });

  it("keeps the closed account's history", async () => {
    const rows = await reader.transactions({
      accountId: accountId("wallet"),
      start: "2026-09-01",
      end: "2026-09-30",
    });
    expect(rows.map((row) => row.amount).sort((a, b) => a - b)).toEqual([
      -2001, -1999, -500, 4000,
    ]);
  });

  it("refuses malformed dates and days that don't exist", async () => {
    for (const [start, end] of [
      ["2026-10", "2026-10-31"],
      ["2026-02-01", "2026-02-31"],
      ["2026-13-01", "2026-13-02"],
    ] as const) {
      await expect(reader.transactions({ start, end })).rejects.toMatchObject({
        code: "invalid-request",
      });
    }
  });

  it("refuses an account id the budget doesn't have, rather than answering nothing", async () => {
    await expect(
      reader.transactions({
        accountId: userB.accountIds.main ?? "missing",
        start: "2026-10-01",
        end: "2026-10-31",
      }),
    ).rejects.toMatchObject({ name: "ActualError", code: "not-found" });
  });

  it("reads payees, notes, and the cleared and reconciled flags", async () => {
    const card = await reader.transactions({
      accountId: accountId("card"),
      start: "2026-10-01",
      end: "2026-10-31",
    });
    const byDate = Object.fromEntries(card.map((row) => [row.date, row]));
    expect(byDate["2026-10-07"]).toMatchObject({
      amount: -1999,
      payeeId: payeeId("Corner Market"),
      cleared: true,
      reconciled: true,
    });
    expect(byDate["2026-10-15"]).toMatchObject({
      amount: -2500,
      payeeId: payeeId("Hardware Hut"),
      cleared: false,
      reconciled: false,
    });
    const split = await reader.transactions({
      accountId: accountId("checking"),
      start: "2026-10-10",
      end: "2026-10-10",
    });
    expect(split.map((row) => row.notes).sort()).toEqual([
      "Food court",
      "Shelves",
    ]);
  });
});

describe("the reader's life", () => {
  it("allows one reader at a time", async () => {
    await expect(source.open()).rejects.toMatchObject({ code: "already-open" });
  });

  it("refuses a second connection in the same process", () => {
    expect(() => createLocalBudgetSource(connectionFor(userB))).toThrow(
      ActualError,
    );
    expect(() => createLocalBudgetSource(connectionFor(userB))).toThrow(
      expect.objectContaining({ code: "process-claimed" }),
    );
  });

  it("refuses reads after close, and reopens the same budget", async () => {
    await reader.close();
    await expect(reader.accounts()).rejects.toMatchObject({ code: "closed" });
    reader = await source.open();
    expect(byName(await reader.accounts())).toEqual(USER_A_EXPECTED.accounts);
  });

  it("turns what Actual throws during a read into an ActualError", async () => {
    // Close the budget behind the adapter's back: Actual's library then
    // throws its own "No budget file is open" on the next read.
    await api.internal?.send("close-budget");
    const thrown = await reader.accounts().catch((error: unknown) => error);
    expect(thrown).toBeInstanceOf(ActualError);
    expect(thrown).toMatchObject({ code: "actual-error" });
  });
});

function payeeId(name: string): string {
  const id = userA.payeeIds[name];
  if (id === undefined) throw new Error(`no seeded payee "${name}"`);
  return id;
}

function categoryId(key: string): string {
  const id = userA.categoryIds[key];
  if (id === undefined) throw new Error(`no seeded category "${key}"`);
  return id;
}
