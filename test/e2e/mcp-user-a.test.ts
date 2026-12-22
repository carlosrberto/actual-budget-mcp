// list_accounts through real MCP: the built server as a child process
// over stdio, user A's API key in its environment, the SDK's client asking
// tools/list then tools/call, the numbers checked against the seed.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TOOLS } from "../../src/tools/index.js";
import { USER_A_EXPECTED } from "../seed/budgets.js";
import { context } from "./helpers.js";
import {
  envFor,
  leakedSecrets,
  logLines,
  type RunningServer,
  startServer,
} from "./mcp.js";

const { userA, userB } = context();
let server: RunningServer;
const answers: string[] = [];

beforeAll(async () => {
  server = await startServer(envFor(userA));
});

afterAll(async () => {
  await server.close();
});

async function call(args: Record<string, unknown>) {
  const result = await server.client.callTool({
    name: "list_accounts",
    arguments: args,
  });
  answers.push(JSON.stringify(result));
  return result;
}

interface Answer {
  accounts: {
    id: string;
    name: string;
    offBudget: boolean;
    closed: boolean;
    balance: { cents: number; formatted: string };
  }[];
  totals: Record<string, { cents: number; formatted: string }>;
  leftOut: { what: string; count: number; why: string }[];
  currency: unknown;
}

function expectedAccount(name: string) {
  const account = USER_A_EXPECTED.accounts.find((a) => a.name === name);
  if (account === undefined) throw new Error(`no expected account ${name}`);
  const formatted =
    USER_A_EXPECTED.formatted[name as keyof typeof USER_A_EXPECTED.formatted];
  return {
    name,
    offBudget: account.offBudget,
    closed: account.closed,
    balance: { cents: account.balance, formatted },
  };
}

describe("tools/list", () => {
  it("offers every tool of the registry, read-only, with its schemas", async () => {
    const { tools } = await server.client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(TOOLS.map((t) => t.name));
    for (const tool of tools) {
      expect(tool.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
      });
      expect(tool.inputSchema).toMatchObject({ additionalProperties: false });
      expect(tool.outputSchema).toBeDefined();
    }
  });
});

describe("tools/call list_accounts", () => {
  it("lists user A's open accounts, on budget first, with balances and totals as the seed says", async () => {
    const result = await call({});
    expect(result.isError).toBeFalsy();
    const answer = result.structuredContent as Answer;
    expect(
      answer.accounts.map(({ name, offBudget, closed, balance }) => ({
        name,
        offBudget,
        closed,
        balance,
      })),
    ).toEqual(
      [
        "Everyday Checking",
        "Travel Card",
        "Rainy Day Savings",
        "Index Fund Brokerage",
      ].map(expectedAccount),
    );
    expect(answer.totals).toEqual({
      all: { cents: USER_A_EXPECTED.totals.all, formatted: "16.491,16\u202F€" },
      onBudget: {
        cents: USER_A_EXPECTED.totals.onBudget,
        formatted: "5.465,41\u202F€",
      },
      offBudget: {
        cents: USER_A_EXPECTED.totals.offBudget,
        formatted: "11.025,75\u202F€",
      },
    });
    expect(answer.currency).toEqual({
      code: "EUR",
      symbol: "€",
      decimalPlaces: 2,
    });
    expect(answer.leftOut).toEqual([
      expect.objectContaining({ what: "closed accounts", count: 1 }),
    ]);
  });

  it("gives the seed's ids, none of user B's", async () => {
    const answer = (await call({ includeClosed: true }))
      .structuredContent as Answer;
    const ids = answer.accounts.map((account) => account.id).sort();
    expect(ids).toEqual(Object.values(userA.accountIds).sort());
    for (const id of Object.values(userB.accountIds))
      expect(ids).not.toContain(id);
  });

  it("lists the closed account last when asked, with the closed total", async () => {
    const answer = (await call({ includeClosed: true }))
      .structuredContent as Answer;
    expect(answer.accounts.at(-1)).toMatchObject(
      expectedAccount("Old Cash Wallet"),
    );
    expect(answer.totals.closed).toEqual({
      cents: USER_A_EXPECTED.totals.closed,
      formatted: "-5,00\u202F€",
    });
    expect(answer.leftOut).toEqual([]);
  });

  it.each([
    ["an unknown argument", { accountId: "anything" }],
    ["a wrong type", { includeClosed: "yes" }],
  ])("refuses %s with an error, never an empty result", async (_, args) => {
    const result = await call(args);
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toBeUndefined();
  });
});

describe("the channel and the log", () => {
  it("put nothing but JSON-RPC on stdout, line by line", () => {
    expect(server.stdoutLines().length).toBeGreaterThan(0);
    expect(server.stdoutProblems()).toEqual([]);
  });

  it("log on stderr as JSON lines naming the tool and outcome, never a secret or an argument", () => {
    const lines = logLines(server.stderr());
    expect(lines).toContainEqual(
      expect.objectContaining({
        event: "tool",
        tool: "list_accounts",
        outcome: "ok",
      }),
    );
    const text = server.stderr();
    expect(leakedSecrets(text, [userA.apiKey])).toEqual([]);
    expect(text).not.toContain("includeClosed");
    expect(text).not.toContain("Everyday Checking");
  });

  it("never put the API key in an answer", () => {
    expect(leakedSecrets(answers.join("\n"), [userA.apiKey])).toEqual([]);
  });
});
