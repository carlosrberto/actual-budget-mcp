import { describe, expect, it } from "vitest";
import * as z from "zod";
import { ActualError } from "../actual/errors.js";
import { defineTool, toToolFailure } from "./define-tool.js";
import { ToolFailure } from "./types.js";

describe("toToolFailure", () => {
  it("keeps an adapter error's code and fixed message", () => {
    const failure = toToolFailure(new ActualError("auth-failed"));
    expect(failure).toBeInstanceOf(ToolFailure);
    expect(failure).toMatchObject({
      code: "auth-failed",
      message: "Actual refused the credential.",
    });
  });

  it("never passes on another error's message", () => {
    const failure = toToolFailure(new Error("/home/someone/secret path"));
    expect(failure.code).toBe("internal-error");
    expect(failure.message).not.toContain("secret");
  });
});

describe("defineTool", () => {
  it("makes whatever run throws a ToolFailure", async () => {
    const tool = defineTool({
      name: "t",
      title: "T",
      description: "d",
      input: z.strictObject({}),
      output: z.strictObject({}),
      hints: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      run: async () => {
        throw new ActualError("network-failure");
      },
    });
    await expect(
      tool.run(
        {},
        {
          budget: { read: async () => undefined as never },
          today: () => "2026-12-21",
        },
      ),
    ).rejects.toMatchObject({ name: "ToolFailure", code: "network-failure" });
  });
});
