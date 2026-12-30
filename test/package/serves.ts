// Whether a server someone installed answers for user A's seeded budget, says
// nothing but MCP on stdout, and ends as it should. For what is installed with
// npm, and what Homebrew installs (test/archive/).

import { expect } from "vitest";
import { context } from "../e2e/helpers.js";
import { leakedSecrets, logLines, type RunningServer } from "../e2e/mcp.js";
import { USER_A_EXPECTED } from "../seed/budgets.js";

/** Every open account's balance: user A's wallet is closed. */
const expected = USER_A_EXPECTED.accounts
  .filter(({ closed }) => !closed)
  .map(({ name, balance }) => ({ name, cents: balance }))
  .sort((a, b) => a.name.localeCompare(b.name));

/** Asks for the accounts, then ends the server as a client does. */
export async function checkServes(
  server: RunningServer,
  version: string,
): Promise<void> {
  try {
    const result = await server.client.callTool({
      name: "list_accounts",
      arguments: {},
    });
    expect(result.isError).toBeFalsy();
    const { accounts } = result.structuredContent as unknown as {
      accounts: { name: string; balance: { cents: number } }[];
    };
    expect(
      accounts
        .map(({ name, balance }) => ({ name, cents: balance.cents }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    ).toEqual(expected);
    expect(server.client.getServerVersion()?.version).toBe(version);
  } finally {
    await server.close();
  }
  expect(await server.exited).toBe(0);
  expect(server.stdoutProblems()).toEqual([]);
  // Every line is JSON: `logLines` fails on a warning of npm's or Node's.
  expect(logLines(server.stderr()).some(({ event }) => event === "tool")).toBe(
    true,
  );
  expect(leakedSecrets(server.stderr(), [context().userA.apiKey])).toEqual([]);
}
