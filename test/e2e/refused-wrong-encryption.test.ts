// User B's budget with a wrong encryption password.

import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import { connectionFor, context, expectNoSecret, refusal } from "./helpers.js";

it("refuses a wrong encryption password, without naming either password", async () => {
  const { userB } = context();
  const wrong = randomBytes(24).toString("base64url");
  const thrown = await refusal(() =>
    createLocalBudgetSource(
      connectionFor(userB, { encryptionPassword: wrong }),
    ).open(),
  );
  expect(thrown).toMatchObject({
    name: "ActualError",
    code: "encryption-failed",
    actualCode: "decrypt-failure",
  });
  expectNoSecret(thrown, [wrong, userB.encryptionPassword ?? "", userB.apiKey]);
});
