// Rules every tool in the registry follows, checked over the registry
// itself, so a new tool is held to them without editing this file.

import { describe, expect, it } from "vitest";
import { TOOLS } from "./index.js";

describe("the tool registry", () => {
  it("has tools with unique snake_case names", () => {
    const names = TOOLS.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[a-z]+(_[a-z]+)*$/);
  });

  it.each(TOOLS.map((tool) => [tool.name, tool] as const))(
    "%s is read-only, says so, and refuses unknown arguments",
    (_, tool) => {
      expect(tool.hints).toEqual({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
      expect(tool.title).not.toBe("");
      expect(tool.description.length).toBeGreaterThan(40);
      expect(tool.input.safeParse({ notAnArgument: true }).success).toBe(false);
    },
  );
});
