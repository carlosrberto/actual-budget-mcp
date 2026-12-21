// A wrong server password. The server rate-limits failed logins (5 per
// 15 minutes), so the suite has this one only.

import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import { connectionFor, context, expectNoSecret, refusal } from "./helpers.js";

it("refuses a wrong password, without naming it", async () => {
  const { ana, password } = context();
  const wrong = randomBytes(24).toString("base64url");
  const source = createLocalBudgetSource(
    connectionFor(ana, { kind: "password", password: wrong }),
  );
  const thrown = await refusal(() => source.open());
  expect(thrown).toMatchObject({
    name: "ActualError",
    code: "auth-failed",
    actualCode: "invalid-password",
  });
  expectNoSecret(thrown, [wrong, password]);
});
