// User A's API key asking for user B's budget: the server keeps a key to the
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

it("refuses user A's key on user B's budget, without naming the key, and cleans up", async () => {
  const { userA, userB } = context();
  const root = await tempRoot();
  const source = createLocalBudgetSource(
    connectionFor(userA, { syncId: userB.syncId }),
    {
      tempRoot: root,
    },
  );
  const thrown = await refusal(() => source.open());
  expect(thrown).toMatchObject({
    name: "ActualError",
    code: "budget-not-found",
  });
  expectNoSecret(thrown, [userA.apiKey, userB.apiKey]);
  expect(await libraryHoldsToken()).toBe(false);
  expect(await entries(root)).toEqual([]);
});
