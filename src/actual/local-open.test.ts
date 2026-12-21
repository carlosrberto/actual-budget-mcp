// open() failing before Actual is reached: no server needed. Its own
// file, because a source claims the process.

import { expect, it } from "vitest";
import { ActualError } from "./errors.js";
import { createLocalBudgetSource } from "./local.js";

it("maps a failure to make the private copy's directory, and stays usable", async () => {
  const missing = "/nonexistent-root-for-a-test/deeper";
  const source = createLocalBudgetSource(
    {
      serverUrl: "https://actual.example.test",
      credential: { kind: "api-key", key: `actual_${"C".repeat(43)}` },
      syncId: "00000000-0000-4000-8000-000000000000",
    },
    { tempRoot: missing },
  );
  for (let attempt = 0; attempt < 2; attempt++) {
    const thrown = await source.open().catch((error: unknown) => error);
    expect(thrown).toBeInstanceOf(ActualError);
    expect(thrown).toMatchObject({ code: "actual-error" });
    expect((thrown as Error).message).not.toContain(missing);
  }
});
