// What the tests of changes share: a server over stdio with writes on, for
// a person whose budget is there to be changed, and what Actual's server
// holds of that budget.

import { ENV } from "../../src/config.js";
import type { SearchTransactionsOutput } from "../../src/tools/search-transactions.js";
import type { SeededPerson } from "../global-setup.js";
import { readStoredBudget } from "../harness/actual-server.js";
import { actualContainer } from "../harness/container.js";
import { type HoldProxy, SYNC_PATH } from "../harness/hold-proxy.js";
import { heldDuring } from "./helpers.js";
import { envFor, type RunningServer, startServer } from "./mcp.js";

export type Row = SearchTransactionsOutput["transactions"][number];

export interface Changed {
  readonly created?: boolean;
  readonly changed?: boolean;
  readonly previousCategory?: { readonly name: string } | null;
  readonly transaction: Row;
}

export interface Writer {
  readonly server: RunningServer;
  /** Calls a tool that should answer; fails with its error if it doesn't. */
  call<Answer = Changed>(
    name: string,
    args: Record<string, unknown>,
  ): Promise<Answer>;
  /** Calls a tool that should fail; its error's text. */
  refused(name: string, args: Record<string, unknown>): Promise<string>;
  /** The matching rows of a fresh download. */
  rows(filter: Record<string, unknown>): Promise<readonly Row[]>;
  /** How many sync messages Actual's server has for the budget. */
  messages(): Promise<number>;
}

export async function writer(
  person: SeededPerson,
  env: Record<string, string> = {},
): Promise<Writer> {
  const server = await startServer(
    envFor(person, { [ENV.writes]: "true", ...env }),
  );
  const ask = (name: string, args: Record<string, unknown>) =>
    server.client.callTool({ name, arguments: args });
  const textOf = (result: Awaited<ReturnType<typeof ask>>) =>
    JSON.stringify(result.content);
  const call = async <Answer>(name: string, args: Record<string, unknown>) => {
    const result = await ask(name, args);
    if (result.isError) throw new Error(`${name} failed: ${textOf(result)}`);
    return result.structuredContent as Answer;
  };
  return {
    server,
    call,
    async refused(name, args) {
      const result = await ask(name, args);
      if (!result.isError) throw new Error(`${name} answered`);
      return textOf(result);
    },
    rows: async (filter) =>
      (await call<SearchTransactionsOutput>("search_transactions", filter))
        .transactions,
    messages: async () =>
      (
        await readStoredBudget(
          actualContainer(),
          person.syncId,
          person.cloudFileId,
        )
      ).messages,
  };
}

/**
 * Makes a change through `proxy`, and ends the request that sends it with
 * `end`; answers how it was refused. The first sync is the open's.
 */
export async function cutShort(
  by: Writer,
  proxy: HoldProxy,
  tool: string,
  args: Record<string, unknown>,
  end: () => void,
): Promise<string> {
  const opening = proxy.holdNext(SYNC_PATH);
  const refused = by.refused(tool, args);
  await heldDuring(opening.held, refused);
  const sending = proxy.holdNext(SYNC_PATH);
  proxy.release();
  await heldDuring(sending.held, refused);
  end();
  return refused;
}
