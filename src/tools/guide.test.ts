// The guide in the server's instructions names tools: each must be one the
// person is given, and each tool must be in it.

import { describe, expect, it } from "vitest";
import { silentLog } from "../log/index.js";
import { GUIDE, guideFor, toolsNamedIn } from "./guide.js";
import {
  createUsedKeys,
  TOOLS,
  type Tool,
  toolsFor,
  toolsOfSeveral,
} from "./index.js";

const ALL = toolsFor({
  budget: {
    read: () => Promise.reject(new Error("not opened")),
    edit: () => Promise.reject(new Error("not opened")),
  },
  log: silentLog,
});
/** Someone with two budgets has these: every tool there is. */
const severalWith = (tools: readonly Tool[]) =>
  toolsOfSeveral(
    ["Home", "Shop"].map((name) => ({
      id: name,
      name,
      writes: tools === ALL,
      tools,
      context: {
        budget: { read: () => Promise.reject(new Error("not opened")) },
        today: () => "2026-12-28",
      },
    })),
    createUsedKeys(),
  );
const SEVERAL = severalWith(ALL);
const names = (tools: readonly { name: string }[]) =>
  tools.map(({ name }) => name).sort();
const namedIn = (text: string) => [...new Set(toolsNamedIn(text))].sort();

describe("the guide", () => {
  it("names every tool of someone whose writes are on, and nothing else", () => {
    expect(namedIn(guideFor(ALL))).toEqual(names(ALL));
  });

  it("names every tool of someone with several budgets, and how to choose one", () => {
    expect(namedIn(guideFor(SEVERAL))).toEqual(names(SEVERAL));
    expect(guideFor(SEVERAL)).toMatch(/^The person has several budgets/);
    expect(guideFor(ALL)).not.toContain("several budgets");
    const reads = severalWith(TOOLS);
    expect(namedIn(guideFor(reads))).toEqual(names(reads));
  });

  it("names every tool of someone who only reads, and none that writes", () => {
    const guide = guideFor(TOOLS);
    expect(namedIn(guide)).toEqual(names(TOOLS));
    expect(guide).not.toMatch(/change|delete|_transaction\b/);
  });

  it("has every line for someone, so a stale name can't hide by dropping its line", () => {
    for (const line of GUIDE) expect(guideFor(SEVERAL)).toContain(line);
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

  // Every client reads it on every connection. Claude Code cuts a server's
  // instructions at 4,096 characters
  // (https://code.claude.com/docs/en/mcp.md, read 2026-12-28), and what
  // comes before the guide takes under 700 (mcp-server.test.ts).
  it("has what keeps a change right before an older one's cut, at 2,048", () => {
    const guide = guideFor(SEVERAL);
    const last = GUIDE.find((line) => line.startsWith("Use the narrowest"));
    if (last === undefined) throw new Error("no such line");
    expect(guide.indexOf(last) + last.length).toBeLessThan(2048 - 700);
  });

  it("stays short, for whoever has every tool", () => {
    expect(guideFor(SEVERAL).length).toBeLessThan(3350);
  });
});

it.each(ALL.map((tool) => [tool.name, tool] as const))(
  "%s names, in its description, only tools whoever has it has too",
  (_, { description, hints }) => {
    const known = names(hints.readOnlyHint ? TOOLS : ALL);
    const mentioned =
      description.match(
        /\b(?:list|search|get|create|update|delete|reconcile|move|apply|merge)(?:_[a-z]+)+/g,
      ) ?? [];
    for (const name of mentioned) expect(known).toContain(name);
  },
);
