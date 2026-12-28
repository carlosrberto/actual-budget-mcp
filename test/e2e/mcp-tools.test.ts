// Every tool of the registry through real MCP: the built server over
// stdio, on user C's budget. The numbers are tools-user-*.test.ts's;
// this shows that each is offered, answers what its output schema says
// (the SDK's client checks it), refuses with its own code, and logs
// nothing it shouldn't. That none writes is tools-write-nothing-*'s.

import { afterAll, beforeAll, expect, it } from "vitest";
import { TOOLS } from "../../src/tools/index.js";
import { context } from "./helpers.js";
import {
  envFor,
  leakedSecrets,
  logLines,
  type RunningServer,
  startServer,
} from "./mcp.js";
import { argsOf } from "./tool-args.js";

const { userC } = context();

let server: RunningServer;

beforeAll(async () => {
  server = await startServer(envFor(userC));
});

afterAll(async () => {
  await server.close();
});

it.each(TOOLS.map((tool) => tool.name))("%s answers", async (name) => {
  const result = await server.client.callTool({
    name,
    arguments: argsOf(name),
  });
  expect(result.isError).toBeFalsy();
  expect(result.structuredContent).toMatchObject({});
});

it.each([
  ["get_category_trend", { category: ["Groceries", "Rent"] }],
  ["get_spending_summary", { byMonth: true, exclude: { account: "Checking" } }],
  ["search_transactions", { categoryGroup: ["Daily"] }],
  ["get_net_worth", { byAccount: true }],
])("%s answers %j", async (name, args) => {
  const result = await server.client.callTool({ name, arguments: args });
  expect(result.isError).toBeFalsy();
});

it.each([
  ["get_category_trend", { category: ["Rent", "Secret Hobby"] }, "not-found"],
  ["get_spending_summary", { exclude: { payee: "Secret Hobby" } }, "not-found"],
  ["get_category_trend", { category: "Secret Hobby" }, "not-found"],
  ["search_transactions", { payee: "Secret Hobby" }, "not-found"],
  ["search_transactions", { start: "2026-02-31" }, ""],
  ["get_net_worth", { start: "2026-12", end: "2026-01" }, "invalid-request"],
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
