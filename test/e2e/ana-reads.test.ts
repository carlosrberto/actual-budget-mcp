// Ana's budget through the adapter, with her API key: the accounts and
// their balances, a month of transactions with a split and transfers,
// and the starting balances. The right answers are in seed/budgets.ts.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ActualError,
  type BudgetReader,
  type BudgetSource,
  createLocalBudgetSource,
} from "../../src/actual/index.js";
import { ANA, ANA_EXPECTED } from "../seed/budgets.js";
import { byName, connectionFor, context } from "./helpers.js";

const { ana, ben } = context();
let source: BudgetSource;
let reader: BudgetReader;

beforeAll(async () => {
  source = createLocalBudgetSource(connectionFor(ana));
  reader = await source.open();
});

afterAll(async () => {
  await reader.close();
});

function accountId(key: string): string {
  const id = ana.accountIds[key];
  if (id === undefined) throw new Error(`no seeded account "${key}"`);
  return id;
}

describe("Ana's accounts", () => {
  it("lists every account with its flags and balance in integer cents", async () => {
    expect(byName(await reader.accounts())).toEqual(ANA_EXPECTED.accounts);
  });

  it("returns the ids the seed made, and none of Ben's", async () => {
    const ids = (await reader.accounts()).map((account) => account.id).sort();
    expect(ids).toEqual(Object.values(ana.accountIds).sort());
    for (const id of Object.values(ben.accountIds))
      expect(ids).not.toContain(id);
  });
});

describe("Ana's transactions", () => {
  it("reads a month of one account with the split's children, not its parent", async () => {
    const rows = await reader.transactions({
      accountId: accountId("checking"),
      start: "2026-10-01",
      end: "2026-10-31",
    });
    const amounts = rows.map((row) => row.amount).sort((a, b) => a - b);
    expect(amounts).toEqual(ANA_EXPECTED.checkingOctober.amounts);
    expect(amounts.reduce((sum, amount) => sum + amount, 0)).toBe(
      ANA_EXPECTED.checkingOctober.sum,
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
      ["2026-10-05", -ANA_EXPECTED.eight115],
      ["2026-10-06", -ANA_EXPECTED.one005],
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
    const expected = ANA.accounts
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
      -2001, -1999, 4000,
    ]);
  });

  it("refuses malformed dates", async () => {
    await expect(
      reader.transactions({ start: "2026-10", end: "2026-10-31" }),
    ).rejects.toMatchObject({
      code: "invalid-request",
    });
  });
});

describe("the reader's life", () => {
  it("allows one reader at a time", async () => {
    await expect(source.open()).rejects.toMatchObject({ code: "already-open" });
  });

  it("refuses a second connection in the same process", () => {
    expect(() => createLocalBudgetSource(connectionFor(ben))).toThrow(
      ActualError,
    );
    expect(() => createLocalBudgetSource(connectionFor(ben))).toThrow(
      expect.objectContaining({ code: "process-claimed" }),
    );
  });

  it("refuses reads after close, and reopens the same budget", async () => {
    await reader.close();
    await expect(reader.accounts()).rejects.toMatchObject({ code: "closed" });
    reader = await source.open();
    expect(byName(await reader.accounts())).toEqual(ANA_EXPECTED.accounts);
  });
});

function categoryId(key: string): string {
  const id = ana.categoryIds[key];
  if (id === undefined) throw new Error(`no seeded category "${key}"`);
  return id;
}
