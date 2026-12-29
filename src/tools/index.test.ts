// Rules every tool in the registry follows, checked over the registry
// itself, so a new tool is held to them without editing this file.

import { describe, expect, it } from "vitest";
import { silentLog } from "../log/index.js";
import { ON_YES } from "./define-change.js";
import { CHANGE_TOOLS, TOOLS, toolsFor } from "./index.js";

const unopened = {
  read: () => Promise.reject(new Error("not opened")),
  edit: () => Promise.reject(new Error("not opened")),
};
const WITH_CHANGES = toolsFor({ budget: unopened, log: silentLog });
const CHANGES = WITH_CHANGES.slice(TOOLS.length);

describe("the tool registry", () => {
  it("has tools with unique names", () => {
    const names = WITH_CHANGES.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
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

  it("offers the tools that change the budget only where changes are possible", () => {
    expect(toolsFor(null)).toBe(TOOLS);
    expect(WITH_CHANGES.slice(0, TOOLS.length)).toEqual(TOOLS);
    expect(CHANGES).toHaveLength(CHANGE_TOOLS.length);
  });

  it.each(CHANGES.map((tool) => [tool.name, tool] as const))(
    "%s says that it writes, and refuses unknown arguments",
    (_, tool) => {
      expect(tool.hints).toEqual({
        readOnlyHint: false,
        // Each tool's own: held next to it (changes.test.ts).
        destructiveHint: expect.any(Boolean),
        idempotentHint: expect.any(Boolean),
        openWorldHint: false,
      });
      expect(tool.title).not.toBe("");
      expect(tool.description).toContain(ON_YES);
      const refused = tool.input.safeParse({ notAnArgument: true });
      expect(refused.error?.issues.map(({ code }) => code)).toContain(
        "unrecognized_keys",
      );
    },
  );
});
