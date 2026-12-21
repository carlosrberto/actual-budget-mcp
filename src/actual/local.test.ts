// The checks createLocalBudgetSource makes before touching Actual. No
// server is needed: every case here is refused before `init`. (Each
// test file runs in its own process, so the claim made by the last test
// doesn't leak into other files.)

import { describe, expect, it } from "vitest";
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
    ["an empty password", { credential: { kind: "password", password: "" } }],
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

describe("one connection per process", () => {
  it("lets the first well-formed connection claim the process, and refuses any other", () => {
    expect(() => createLocalBudgetSource(GOOD)).not.toThrow();
    expect(refusedWith(GOOD)).toMatchObject({ code: "process-claimed" });
    expect(
      refusedWith({
        ...GOOD,
        credential: { kind: "password", password: "another" },
      }),
    ).toMatchObject({ code: "process-claimed" });
  });
});
