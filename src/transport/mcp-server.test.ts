// The MCP server built from the registry, driven by the SDK's own
// client over its in-memory transport, with a fake budget: how tools
// are listed, called, refused and logged. The end-to-end tests do the
// same over stdio against a real Actual.

import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { afterEach, describe, expect, it } from "vitest";
import { ActualError } from "../actual/errors.js";
import { budgetFormatFromPrefs } from "../actual/format.js";
import type { BudgetReader } from "../actual/index.js";
import type { LogEntry } from "../log/index.js";
import { TOOLS } from "../tools/index.js";
import type { BudgetAccess } from "../tools/types.js";
import { createMcpServer } from "./mcp-server.js";

const reader = {
  accounts: async () => [
    {
      id: "a1",
      name: "Checking",
      offBudget: false,
      closed: false,
      balance: 1050,
    },
  ],
  accountTotals: async () => ({
    all: 1050,
    onBudget: 1050,
    offBudget: 0,
    closed: 0,
  }),
  format: async () => budgetFormatFromPrefs({ defaultCurrencyCode: "GBP" }),
} as unknown as BudgetReader;

const working: BudgetAccess = { read: (use) => use(reader) };
const refusing: BudgetAccess = {
  read: async () => {
    throw new ActualError("auth-failed");
  },
};

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function connect(budget: BudgetAccess) {
  const logged: LogEntry[] = [];
  let tick = 0;
  const server = createMcpServer({
    name: "test",
    version: "0.0.0",
    tools: TOOLS,
    context: { budget },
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

describe("tools/list", () => {
  it("lists list_accounts as read-only, with strict input and an output schema", async () => {
    const { client } = await connect(working);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(["list_accounts"]);
    const [tool] = tools;
    expect(tool?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(tool?.inputSchema).toMatchObject({
      type: "object",
      additionalProperties: false,
      properties: { includeClosed: { type: "boolean" } },
    });
    expect(tool?.inputSchema.required ?? []).toEqual([]);
    expect(tool?.outputSchema).toMatchObject({ type: "object" });
  });
});

describe("tools/call", () => {
  it("answers with structured content and the same JSON as text, and logs no argument", async () => {
    const { client, logged } = await connect(working);
    const result = await client.callTool({
      name: "list_accounts",
      arguments: { includeClosed: false },
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      accounts: [{ id: "a1", balance: { cents: 1050, formatted: "£10.50" } }],
    });
    expect(result.content).toEqual([
      { type: "text", text: JSON.stringify(result.structuredContent) },
    ]);
    expect(logged).toEqual([
      {
        level: "info",
        event: "tool",
        tool: "list_accounts",
        outcome: "ok",
        durationMs: 7,
      },
    ]);
  });

  it.each([
    ["an unknown argument", { accountId: "a1" }],
    ["a wrong type", { includeClosed: "yes" }],
  ])("answers %s with an error, not an empty result", async (_, args) => {
    const { client } = await connect(working);
    const result = await client.callTool({
      name: "list_accounts",
      arguments: args,
    });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
  });

  it("answers an adapter refusal with its code and fixed message, and logs the code", async () => {
    const { client, logged } = await connect(refusing);
    const result = await client.callTool({
      name: "list_accounts",
      arguments: {},
    });
    expect(result).toMatchObject({
      isError: true,
      content: [
        { type: "text", text: "auth-failed: Actual refused the credential." },
      ],
    });
    expect(logged).toEqual([
      expect.objectContaining({ outcome: "failed", code: "auth-failed" }),
    ]);
  });

  it("refuses an unknown tool", async () => {
    const { client } = await connect(working);
    await expect(
      client.callTool({ name: "delete_budget", arguments: {} }),
    ).rejects.toThrow();
  });
});
