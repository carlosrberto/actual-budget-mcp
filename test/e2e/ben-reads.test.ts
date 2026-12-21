// Ben's budget through the adapter, with his own API key and his
// budget's encryption password: his accounts only, a row made after the
// upload (a sync message, encrypted), and a split whose children don't
// add up to its parent.

import { expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import { readStoredBudget } from "../harness/actual-server.js";
import { ANA, BEN_EXPECTED } from "../seed/budgets.js";
import { byName, connectionFor, context } from "./helpers.js";

it("has Ben's after-upload change on the server as sync messages, not in the file", async () => {
  const { ben, containerId } = context();
  const stored = await readStoredBudget(
    containerId,
    ben.syncId,
    ben.cloudFileId,
  );
  expect(stored.messages).toBeGreaterThan(0);
});

it("reads Ben's encrypted budget, his accounts only, and changes made after its upload", async () => {
  const { ben } = context();
  const reader = await createLocalBudgetSource(connectionFor(ben)).open();
  try {
    const accounts = await reader.accounts();
    expect(byName(accounts)).toEqual(BEN_EXPECTED.accounts);
    const anaNames = ANA.accounts.map((account) => account.name);
    for (const account of accounts)
      expect(anaNames).not.toContain(account.name);

    const rows = await reader.transactions({
      accountId: ben.accountIds.main ?? "missing",
      start: "2026-10-01",
      end: "2026-10-31",
    });
    expect(rows.map((row) => row.amount).sort((a, b) => a - b)).toEqual(
      BEN_EXPECTED.mainOctober.amounts,
    );
    expect(rows.find((row) => row.date === "2026-10-18")).toMatchObject({
      amount: -1250,
      notes: "Bus pass",
      payeeId: ben.payeeIds["City Transit"],
    });

    // The sidebar's totals count the split's children (-2500), the
    // balance its parent (-3000).
    expect(await reader.accountTotals()).toEqual(BEN_EXPECTED.totals);
    expect((await reader.format()).currency).toEqual({
      code: "JPY",
      symbol: "¥",
      decimalPlaces: 0,
    });
  } finally {
    await reader.close();
  }
});
