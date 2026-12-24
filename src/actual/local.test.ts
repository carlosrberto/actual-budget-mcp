// The checks createLocalBudgetSource makes before touching Actual. No
// server is needed: every case here is refused before `init`. (Each
// test file runs in its own process, so the claim made by the last test
// doesn't leak into other files.)

import { describe, expect, it } from "vitest";
import type { EditableSource } from "./editable.js";
import { createLocalBudgetSource } from "./local.js";
import type { ActualConnection } from "./types.js";

const KEY = `actual_${"A".repeat(43)}`;
const GOOD: ActualConnection = {
  serverUrl: "https://actual.example.test/",
  credential: { kind: "api-key", key: KEY },
  syncId: "00000000-0000-4000-8000-000000000000",
};

function refusedWith(connection: ActualConnection) {
  try {
    createLocalBudgetSource(connection);
  } catch (thrown) {
    return thrown as Error & { code?: string };
  }
  throw new Error("expected a refusal");
}

describe("createLocalBudgetSource refuses a malformed connection", () => {
  it.each([
    ["no URL", { serverUrl: "not a url" }],
    ["another scheme", { serverUrl: "ftp://actual.example.test" }],
    ["user info", { serverUrl: `https://user:${KEY}@actual.example.test` }],
    ["a query", { serverUrl: `https://actual.example.test/?token=${KEY}` }],
    [
      "a malformed API key",
      { credential: { kind: "api-key", key: "actual_short" } },
    ],
    ["an empty sync id", { syncId: "  " }],
  ] as const)("with %s", (_, change) => {
    const error = refusedWith({ ...GOOD, ...change } as ActualConnection);
    expect(error).toMatchObject({
      name: "ActualError",
      code: "invalid-connection",
    });
    expect(error.message).not.toContain(KEY);
  });
});

describe("a password credential", () => {
  it("is refused, saying why, before it claims the process", () => {
    const error = refusedWith({
      ...GOOD,
      // As untyped configuration could pass it.
      credential: { kind: "password", password: "invented-password" },
    } as unknown as ActualConnection);
    expect(error).toMatchObject({ code: "invalid-connection" });
    expect(error.message).toContain("opens every budget on the server");
    expect(error.message).not.toContain("invented-password");
  });
});

describe("one connection per process", () => {
  let source: EditableSource | undefined;

  it("lets the first well-formed connection claim the process, and refuses any other", () => {
    source = createLocalBudgetSource(GOOD);
    expect(refusedWith(GOOD)).toMatchObject({ code: "process-claimed" });
    expect(
      refusedWith({
        ...GOOD,
        credential: { kind: "api-key", key: `actual_${"B".repeat(43)}` },
      }),
    ).toMatchObject({ code: "process-claimed" });
  });

  it("doesn't open for a change unless it was made for that, asking nothing of Actual", async () => {
    await expect(source?.openToEdit()).rejects.toMatchObject({
      code: "writes-off",
    });
  });
});
