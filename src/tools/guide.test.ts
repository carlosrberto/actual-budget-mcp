// The guide in the server's instructions names tools: each must be one the
// person is given, and each tool must be in it.

import { describe, expect, it } from "vitest";
import { silentLog } from "../log/index.js";
import { GUIDE, guideFor, toolsNamedIn } from "./guide.js";
import { TOOLS, toolsFor } from "./index.js";

const ALL = toolsFor({
  budget: { edit: () => Promise.reject(new Error("not opened")) },
  log: silentLog,
});
const names = (tools: readonly { name: string }[]) =>
  tools.map(({ name }) => name).sort();
const namedIn = (text: string) => [...new Set(toolsNamedIn(text))].sort();

describe("the guide", () => {
  it("names every tool of someone whose writes are on, and nothing else", () => {
    expect(namedIn(guideFor(ALL))).toEqual(names(ALL));
  });

  it("names every tool of someone who only reads, and none that writes", () => {
    const guide = guideFor(TOOLS);
    expect(namedIn(guide)).toEqual(names(TOOLS));
    expect(guide).not.toMatch(/change|delete|_transaction\b/);
  });

  it("has every line for someone, so a stale name can't hide by dropping its line", () => {
    for (const line of GUIDE) expect(guideFor(ALL)).toContain(line);
  });

  it("writes a tool's name only in backticks, where it is checked", () => {
    for (const line of GUIDE) {
      expect(line.replace(/`[^`]*`/g, "")).not.toMatch(/[a-z]_[a-z]/);
    }
  });

  it("leaves out a line that names a tool the person doesn't have", () => {
    const without = ALL.filter(({ name }) => name !== "delete_transaction");
    expect(guideFor(without)).not.toContain("delete_transaction");
    expect(guideFor([])).toBe("");
  });

  it("stays short: every client reads it on every connection", () => {
    expect(guideFor(ALL).length).toBeLessThan(1500);
  });
});

it.each(ALL.map((tool) => [tool.name, tool] as const))(
  "%s names, in its description, only tools whoever has it has too",
  (_, { description, hints }) => {
    const known = names(hints.readOnlyHint ? TOOLS : ALL);
    const mentioned =
      description.match(
        /\b(?:list|search|get|create|update|delete|reconcile)(?:_[a-z]+)+/g,
      ) ?? [];
    for (const name of mentioned) expect(known).toContain(name);
  },
);
