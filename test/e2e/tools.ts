// Running a tool as the server does, but on a day the test chooses: its
// real worker process, over a real download from Actual, with only the
// clock given. For answers that depend on the day; mcp-tools.test.ts
// covers the same tools through MCP.

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type * as z from "zod";
import { sweepStaleCopies } from "../../src/actual/copies.js";
import { forkWorker } from "../../src/principals/fork.js";
import { createWorkerSource } from "../../src/principals/worker-source.js";
import {
  type BudgetAccess,
  budgetAccess,
  type Tool,
} from "../../src/tools/index.js";
import type { SeededPerson } from "../global-setup.js";
import { context } from "./helpers.js";

export interface ToolRunner {
  /** Runs it with arguments as a client sends them; checks its answer too. */
  run<Answer>(tool: Tool, args?: Record<string, unknown>): Promise<Answer>;
  /** What the tools read through. */
  readonly budget: BudgetAccess;
  stop(): Promise<void>;
}

export async function toolRunner(
  person: SeededPerson,
  today: string,
): Promise<ToolRunner> {
  const { serverUrl, serverEntry } = context();
  const tempRoot = await mkdtemp(join(tmpdir(), "e2e-tools-"));
  const source = createWorkerSource({
    spawn: () =>
      forkWorker(join(dirname(serverEntry), "worker.js"), {
        PATH: process.env.PATH,
        NODE_ENV: "production",
      }),
    spec: () => ({
      serverUrl,
      syncId: person.syncId,
      apiKey: { value: person.apiKey },
      tempRoot,
    }),
    requestTimeoutMs: 120_000,
    sweep: () => sweepStaleCopies(tempRoot),
    log: { write: () => undefined },
  });
  const budget = budgetAccess(source);
  const toolContext = { budget, today: () => today };
  return {
    budget,
    async run<Answer>(tool: Tool, args: Record<string, unknown> = {}) {
      const answer = await tool.run(tool.input.parse(args), toolContext);
      return (tool.output as z.ZodType<Answer>).parse(answer);
    },
    stop: () => source.stop(),
  };
}
