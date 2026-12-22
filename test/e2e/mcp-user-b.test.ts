// list_accounts through real MCP for user B: their own key, their encrypted
// budget, in yen; the sidebar's totals that count a split's children;
// and the 2026-07-28 protocol era, which serveStdio also serves.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TOOLS } from "../../src/tools/index.js";
import { USER_B_EXPECTED } from "../seed/budgets.js";
import { context } from "./helpers.js";
import {
  envFor,
  leakedSecrets,
  type RunningServer,
  startServer,
} from "./mcp.js";

const { userB } = context();

interface Answer {
  accounts: { name: string; balance: { cents: number; formatted: string } }[];
  totals: Record<string, { cents: number; formatted: string }>;
  currency: unknown;
}

function expectUserBsAnswer(answer: Answer): void {
  expect(
    answer.accounts.map(({ name, balance }) => ({ name, balance })),
  ).toEqual([
    {
      name: "Main Account",
      balance: {
        cents: 71500,
        formatted: USER_B_EXPECTED.formatted["Main Account"],
      },
    },
    {
      name: "Emergency Fund",
      balance: {
        cents: 300000,
        formatted: USER_B_EXPECTED.formatted["Emergency Fund"],
      },
    },
  ]);
  // The balance follows the split's parent (71500); the sidebar's
  // "On budget" total its children (72000), as Actual's app shows.
  expect(answer.totals).toEqual({
    all: { cents: USER_B_EXPECTED.totals.all, formatted: "¥3,720" },
    onBudget: { cents: USER_B_EXPECTED.totals.onBudget, formatted: "¥720" },
    offBudget: { cents: USER_B_EXPECTED.totals.offBudget, formatted: "¥3,000" },
  });
  expect(answer.currency).toEqual({
    code: "JPY",
    symbol: "¥",
    decimalPlaces: 0,
  });
}

describe("over the 2025 protocol, as today's clients connect", () => {
  let server: RunningServer;
  beforeAll(async () => {
    server = await startServer(envFor(userB));
  });
  afterAll(async () => {
    await server.close();
  });

  it("lists user B's accounts in yen, with the sidebar's totals", async () => {
    const result = await server.client.callTool({
      name: "list_accounts",
      arguments: {},
    });
    expect(result.isError).toBeFalsy();
    expectUserBsAnswer(result.structuredContent as Answer);
    expect(server.stdoutProblems()).toEqual([]);
    const secrets = [userB.apiKey, userB.encryptionPassword ?? "unset"];
    expect(
      leakedSecrets(`${server.stderr()}\n${JSON.stringify(result)}`, secrets),
    ).toEqual([]);
  });
});

describe("over the 2026-07-28 protocol", () => {
  let server: RunningServer;
  beforeAll(async () => {
    server = await startServer(envFor(userB), { modern: true });
  });
  afterAll(async () => {
    await server.close();
  });

  it("negotiates it, and answers the same", async () => {
    expect(server.client.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    const { tools } = await server.client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(TOOLS.map((t) => t.name));
    const result = await server.client.callTool({
      name: "list_accounts",
      arguments: {},
    });
    expect(result.isError).toBeFalsy();
    expectUserBsAnswer(result.structuredContent as Answer);
    expect(server.stdoutProblems()).toEqual([]);
  });
});
