// Ben's budget through the adapter, with his own API key: his accounts
// only.

import { expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import { ANA, BEN_EXPECTED } from "../seed/budgets.js";
import { byName, connectionFor, context } from "./helpers.js";

it("reads Ben's accounts and nothing of Ana's", async () => {
  const { ben } = context();
  const reader = await createLocalBudgetSource(connectionFor(ben)).open();
  try {
    const accounts = await reader.accounts();
    expect(byName(accounts)).toEqual(BEN_EXPECTED.accounts);
    const anaNames = ANA.accounts.map((account) => account.name);
    for (const account of accounts)
      expect(anaNames).not.toContain(account.name);
  } finally {
    await reader.close();
  }
});
