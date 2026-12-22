// User B's budget is encrypted: without its password it can't be opened.

import { expect, it } from "vitest";
import type { ActualConnection } from "../../src/actual/index.js";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import { connectionFor, context, expectNoSecret, refusal } from "./helpers.js";

it("refuses user B's encrypted budget without its password", async () => {
  const { userB } = context();
  const { encryptionPassword: _, ...withoutPassword }: ActualConnection =
    connectionFor(userB);
  const thrown = await refusal(() =>
    createLocalBudgetSource(withoutPassword).open(),
  );
  expect(thrown).toMatchObject({
    name: "ActualError",
    code: "encryption-failed",
  });
  expectNoSecret(thrown, [userB.apiKey]);
});
