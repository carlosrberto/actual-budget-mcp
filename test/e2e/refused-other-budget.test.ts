// Ana's API key asking for Ben's budget: the server keeps a key to the
// budgets it was made for, so the adapter can't open it. A failed open
// leaves no token in the library and no copy on disk.

import { expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import {
  connectionFor,
  context,
  entries,
  expectNoSecret,
  libraryHoldsToken,
  refusal,
  tempRoot,
} from "./helpers.js";

it("refuses Ana's key on Ben's budget, without naming the key, and cleans up", async () => {
  const { ana, ben } = context();
  const root = await tempRoot();
  const source = createLocalBudgetSource(
    connectionFor(ana, { syncId: ben.syncId }),
    {
      tempRoot: root,
    },
  );
  const thrown = await refusal(() => source.open());
  expect(thrown).toMatchObject({
    name: "ActualError",
    code: "budget-not-found",
  });
  expectNoSecret(thrown, [ana.apiKey, ben.apiKey]);
  expect(await libraryHoldsToken()).toBe(false);
  expect(await entries(root)).toEqual([]);
});
