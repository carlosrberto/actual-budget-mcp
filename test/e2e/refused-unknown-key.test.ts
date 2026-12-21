// A well-formed API key the server never issued.

import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import { connectionFor, context, expectNoSecret, refusal } from "./helpers.js";

it("refuses an unknown API key, without naming it", async () => {
  const { ana } = context();
  const key = `actual_${randomBytes(32).toString("base64url")}`;
  const source = createLocalBudgetSource(
    connectionFor(ana, { kind: "api-key", key }),
  );
  const thrown = await refusal(() => source.open());
  expect(thrown).toMatchObject({ name: "ActualError", code: "auth-failed" });
  expectNoSecret(thrown, [key]);
});
