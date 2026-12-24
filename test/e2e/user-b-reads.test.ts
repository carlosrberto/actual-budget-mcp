// User B's budget through the adapter, with their own API key and their
// budget's encryption password: their accounts only, a row made after the
// upload (a sync message, encrypted), and a split whose children don't
// add up to its parent.

import { expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import { readStoredBudget } from "../harness/actual-server.js";
import { actualContainer } from "../harness/container.js";
import { USER_A, USER_B_EXPECTED } from "../seed/budgets.js";
import { byName, connectionFor, context } from "./helpers.js";

it("has user B's after-upload change on the server as sync messages, not in the file", async () => {
  const { userB } = context();
  const stored = await readStoredBudget(
    actualContainer(),
    userB.syncId,
    userB.cloudFileId,
  );
  expect(stored.messages).toBeGreaterThan(0);
});

it("reads user B's encrypted budget, their accounts only, and changes made after its upload", async () => {
  const { userB } = context();
  const reader = await createLocalBudgetSource(connectionFor(userB)).open();
  try {
    const accounts = await reader.accounts();
    expect(byName(accounts)).toEqual(USER_B_EXPECTED.accounts);
    const userANames = USER_A.accounts.map((account) => account.name);
    for (const account of accounts)
      expect(userANames).not.toContain(account.name);

    const rows = await reader.transactions({
      accountId: userB.accountIds.main ?? "missing",
      start: "2026-10-01",
      end: "2026-10-31",
    });
    expect(rows.map((row) => row.amount).sort((a, b) => a - b)).toEqual(
      USER_B_EXPECTED.mainOctober.amounts,
    );
    expect(rows.find((row) => row.date === "2026-10-18")).toMatchObject({
      amount: -1250,
      notes: "Bus pass",
      payeeId: userB.payeeIds["City Transit"],
    });

    // The sidebar's totals count the split's children (-2500), the
    // balance its parent (-3000).
    expect(await reader.accountTotals()).toEqual(USER_B_EXPECTED.totals);
    expect((await reader.format()).currency).toEqual({
      code: "JPY",
      symbol: "¥",
      decimalPlaces: 0,
    });
  } finally {
    await reader.close();
  }
});
