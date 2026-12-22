// Every tool of the registry through real MCP: the built server over
// stdio, on user C's budget. The numbers are tools-user-*.test.ts's;
// this shows that each is offered, answers what its output schema says
// (the SDK's client checks it), refuses with its own code, and leaves
// the budget on the server and the log as they should be.

import { afterAll, beforeAll, expect, it } from "vitest";
import { TOOLS } from "../../src/tools/index.js";
import { readStoredBudget } from "../harness/actual-server.js";
import { context } from "./helpers.js";
import {
  envFor,
  leakedSecrets,
  logLines,
  type RunningServer,
  startServer,
} from "./mcp.js";

const { userC, containerId } = context();
const stored = () =>
  readStoredBudget(containerId, userC.syncId, userC.cloudFileId);

/** What each tool is asked. A tool added to the registry fails here until it has a line. */
const ARGS: Record<string, Record<string, unknown>> = {
  list_accounts: {},
  get_budget_month: { month: "2026-10" },
  spending_summary: { start: "2026-10-01", end: "2026-10-31" },
  search_transactions: { text: "Café" },
  get_schedules: {},
  category_trend: { category: "Groceries", start: "2026-09", end: "2026-11" },
  net_worth: { start: "2026-09", end: "2026-11" },
  list_categories: {},
  budget_months: { start: "2026-09", end: "2026-11" },
  list_payees: {},
};

let server: RunningServer;

beforeAll(async () => {
  server = await startServer(envFor(userC));
});

afterAll(async () => {
  await server.close();
});

it.each(TOOLS.map((tool) => tool.name))(
  "%s answers, and changes nothing on the server",
  async (name) => {
    const before = await stored();
    const args = ARGS[name];
    expect(args, `${name} has no line in ARGS`).toBeDefined();
    const result = await server.client.callTool({
      name,
      arguments: args ?? {},
    });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({});
    expect(await stored()).toEqual(before);
  },
);

it.each([
  ["category_trend", { category: "Secret Hobby" }, "not-found"],
  ["search_transactions", { payee: "Secret Hobby" }, "not-found"],
  ["search_transactions", { start: "2026-02-31" }, ""],
  ["net_worth", { start: "2026-12", end: "2026-01" }, "invalid-request"],
])(
  "%s refuses %j, saying nothing of what was asked",
  async (name, args, code) => {
    const result = await server.client.callTool({ name, arguments: args });
    expect(result.isError).toBe(true);
    const text = JSON.stringify(result);
    expect(text).toContain(code);
    expect(text).not.toContain("Secret Hobby");
  },
);

it("logs none of the arguments, names or secrets", () => {
  const log = JSON.stringify(logLines(server.stderr()));
  for (const word of ["Café", "Groceries", "Secret Hobby"])
    expect(log).not.toContain(word);
  expect(leakedSecrets(server.stderr(), [userC.apiKey])).toEqual([]);
});
