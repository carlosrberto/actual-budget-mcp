// Ana's budget opened with the server password instead of an API key:
// the same answers, and the session is signed out on close.

import { expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import { ANA_EXPECTED } from "../seed/budgets.js";
import { byName, connectionFor, context } from "./helpers.js";

it("reads Ana's accounts with the password credential", async () => {
  const { ana, password } = context();
  const reader = await createLocalBudgetSource(
    connectionFor(ana, { kind: "password", password }),
  ).open();
  try {
    expect(byName(await reader.accounts())).toEqual(ANA_EXPECTED.accounts);
  } finally {
    await reader.close();
  }
});
