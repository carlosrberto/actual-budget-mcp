// Ana's API key asking for Ben's budget: the server keeps a key to the
// budgets it was made for, so the adapter can't open it.

import { expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import { connectionFor, context, expectNoSecret, refusal } from "./helpers.js";

it("refuses Ana's key on Ben's budget, without naming the key", async () => {
  const { ana, ben } = context();
  const source = createLocalBudgetSource({
    ...connectionFor(ana),
    syncId: ben.syncId,
  });
  const thrown = await refusal(() => source.open());
  expect(thrown).toMatchObject({
    name: "ActualError",
    code: "budget-not-found",
  });
  expectNoSecret(thrown, [ana.apiKey, ben.apiKey]);
});
