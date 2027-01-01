// The MCP server built from a registry, driven by the SDK's own client
// over its in-memory transport. The tools are this test's own fakes,
// so nothing here changes when a real tool is added; the real tools
// are checked in tools/index.test.ts and end to end.

import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { afterEach, describe, expect, it } from "vitest";
import * as z from "zod";
import type { LogEntry } from "../log/index.js";
import { defineTool } from "../tools/define-tool.js";
import { type Tool, ToolFailure } from "../tools/types.js";
import { ICONS } from "./icon.js";
import { createMcpServer } from "./mcp-server.js";

const HINTS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const output = z.strictObject({ value: z.int() });

/** A tool whose `run` is the test's; built as real tools are. */
function fake(name: string, run: (input: { n: number }) => Promise<unknown>) {
  return defineTool({
    name,
    title: `Fake ${name}`,
    description: `The ${name} fake.`,
    input: z.strictObject({ n: z.int().default(1) }),
    output,
    hints: HINTS,
    run: run as (input: { n: number }) => Promise<{ value: number }>,
  });
}

/** A registry Tool that throws past defineTool's mapping. */
const raw: Tool = {
  ...fake("raw", async () => ({ value: 0 })),
  run: async () => {
    throw new Error("/a/path/with secret words");
  },
};

const TOOLS: readonly Tool[] = [
  fake("echo", async ({ n }) => ({ value: n })),
  fake("refuses", async () => {
    throw new ToolFailure("not-found", "The budget has no such item.");
  }),
  fake("breaks_schema", async () => ({ value: 1.5 })),
  raw,
];

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function connect(tools = TOOLS) {
  const logged: LogEntry[] = [];
  let tick = 0;
  const server = createMcpServer({
    name: "test",
    version: "0.0.0",
    tools,
    context: {
      budget: { read: async () => undefined as never },
      today: () => "2026-12-21",
    },
    log: { write: (entry) => logged.push(entry) },
    clock: () => (tick += 7),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(clientSide);
  close = async () => {
    await client.close();
    await server.close();
  };
  return { client, logged };
}

describe("the instructions", () => {
  const writer: Tool = {
    ...fake("writer", async () => ({ value: 0 })),
    hints: { ...HINTS, readOnlyHint: false },
  };

  it("say that nothing changes the budget only when no tool does", async () => {
    const { client } = await connect();
    expect(client.getInstructions()).toContain("read-only: nothing here");
  });

  it("say when to change it, once a tool can", async () => {
    const { client } = await connect([...TOOLS, writer]);
    const told = client.getInstructions();
    expect(told).not.toContain("read-only");
    expect(told).toContain("Make a change only when the person asks");
  });

  it("say which tool is for what, of the tools given", async () => {
    const guided = [
      "get_spending_summary",
      "search_transactions",
      "create_transaction",
    ].map((name) => fake(name, async () => ({ value: 0 })));
    const { client } = await connect(guided);
    const told = client.getInstructions();
    expect(told).toContain("What was spent in a period");
    // Its line names a tool that isn't there.
    expect(told).not.toContain("update_transaction");
  });
});

describe("the instructions as a whole", () => {
  it("fit in what Claude Code reads, whatever the guide has", async () => {
    const all: Tool[] = [
      ...TOOLS,
      {
        ...fake("w", async () => ({ value: 0 })),
        hints: { ...HINTS, readOnlyHint: false },
      },
    ];
    const { client } = await connect(all);
    // With the guide's own limit (guide.test.ts), under its 4,096.
    expect(client.getInstructions()?.length).toBeLessThan(700);
  });
});

describe("what the server says it is", () => {
  it("has a title, a description and an icon, beside its name and version", async () => {
    const { client } = await connect();
    expect(client.getServerVersion()).toEqual({
      name: "test",
      version: "0.0.0",
      title: "Actual Budget MCP server",
      description: expect.stringContaining("Actual Budget"),
      icons: ICONS,
    });
  });
});

describe("tools/list", () => {
  it("doesn't promise to announce changes: it never does", async () => {
    const { client } = await connect();
    expect(client.getServerCapabilities()?.tools).toEqual({
      listChanged: false,
    });
  });

  it("lists every tool of the registry given, with its title, hints and schemas", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(TOOLS.map((t) => t.name));
    for (const tool of tools) {
      expect(tool.title).toBe(`Fake ${tool.name}`);
      expect(tool.annotations).toMatchObject(HINTS);
      expect(tool.inputSchema).toMatchObject({
        type: "object",
        additionalProperties: false,
        properties: { n: { type: "integer" } },
      });
      expect(tool.outputSchema).toMatchObject({
        type: "object",
        properties: { value: { type: "integer" } },
      });
    }
  });
});

describe("tools/call", () => {
  it("answers with structured content and the same JSON as text, logging no argument", async () => {
    const { client, logged } = await connect();
    const result = await client.callTool({
      name: "echo",
      arguments: { n: 41 },
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ value: 41 });
    expect(result.content).toEqual([{ type: "text", text: '{"value":41}' }]);
    expect(logged).toEqual([
      {
        level: "info",
        event: "tool",
        tool: "echo",
        outcome: "ok",
        durationMs: 7,
      },
    ]);
  });

  it.each([
    ["an unknown argument", { n: 1, other: true }],
    ["a wrong type", { n: "one" }],
  ])("answers %s with an error, not an empty result", async (_, args) => {
    const { client } = await connect();
    const result = await client.callTool({ name: "echo", arguments: args });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
  });

  it("answers a ToolFailure with its code and message, and logs the code", async () => {
    const { client, logged } = await connect();
    const result = await client.callTool({ name: "refuses", arguments: {} });
    expect(result).toMatchObject({
      isError: true,
      content: [
        { type: "text", text: "not-found: The budget has no such item." },
      ],
    });
    expect(logged).toEqual([
      expect.objectContaining({
        tool: "refuses",
        outcome: "failed",
        code: "not-found",
      }),
    ]);
  });

  it("logs which budget a call was about, when the tool says", async () => {
    const about = (name: string, run: () => Promise<{ value: number }>) => ({
      ...fake(name, run),
      budgetId: () => "b-shop",
    });
    const { client, logged } = await connect([
      about("works", async () => ({ value: 1 })),
      about("fails", async () => {
        throw new ToolFailure("not-found", "The budget has no such item.");
      }),
    ]);
    await client.callTool({ name: "works", arguments: {} });
    await client.callTool({ name: "fails", arguments: {} });
    expect(logged).toEqual([
      expect.objectContaining({ budget: "b-shop", outcome: "ok" }),
      expect.objectContaining({ budget: "b-shop", outcome: "failed" }),
    ]);
  });

  it("answers anything else a tool throws with one fixed failure, never its message", async () => {
    const { client, logged } = await connect();
    const result = await client.callTool({ name: "raw", arguments: {} });
    expect(result).toMatchObject({
      isError: true,
      content: [
        {
          type: "text",
          text: "internal-error: The tool failed unexpectedly.",
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(JSON.stringify(logged)).not.toContain("secret");
    expect(logged).toEqual([
      expect.objectContaining({ outcome: "failed", code: "internal-error" }),
    ]);
  });

  it("refuses an answer that doesn't match the tool's output schema", async () => {
    const { client } = await connect();
    const result = await client.callTool({
      name: "breaks_schema",
      arguments: {},
    });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
  });

  it("refuses an unknown tool", async () => {
    const { client } = await connect();
    await expect(
      client.callTool({ name: "delete_budget", arguments: {} }),
    ).rejects.toThrow();
  });
});
