// A well-formed API key the server never issued.

import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import {
  connectionFor,
  context,
  entries,
  expectNoSecret,
  refusal,
  tempRoot,
} from "./helpers.js";

it("refuses an unknown API key, without naming it", async () => {
  const { userA } = context();
  const key = `actual_${randomBytes(32).toString("base64url")}`;
  const root = await tempRoot();
  const source = createLocalBudgetSource(
    connectionFor(userA, { credential: { kind: "api-key", key } }),
    { tempRoot: root },
  );
  const thrown = await refusal(() => source.open());
  expect(thrown).toMatchObject({ name: "ActualError", code: "auth-failed" });
  expectNoSecret(thrown, [key]);
  expect(await entries(root)).toEqual([]);
});
