import { describe, expect, it } from "vitest";

// Phase 0: proves that the toolchain resolves and runs an ESM
// TypeScript module. Real tests start in phase 1.
describe("entry point", () => {
  it("loads", async () => {
    const entry = await import("./index.js");
    expect(entry).toBeDefined();
  });
});
