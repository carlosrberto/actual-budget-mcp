// Builds the MCP server from the tool registry. Knows MCP, nothing
// about people or Actual: it registers each tool with its schemas and
// hints, runs it, and turns its answer or its ToolFailure into an MCP
// tool result. It logs each call's tool, outcome and duration, never
// its arguments or its answer.
//
// Read in @modelcontextprotocol/server 2.6.0 (dist/mcp-*.mjs,
// dist/extension-*.d.mts), and relied on here:
//
// - `registerTool(name, { title, description, inputSchema,
//   outputSchema, annotations }, cb)`: `tools/list` advertises both
//   schemas as JSON Schema (from Zod's own Standard Schema JSON
//   conversion) and the annotations as given.
// - `tools/call` validates the arguments against `inputSchema` before
//   the callback runs; a failure, like anything the callback throws, is
//   answered as a tool result with `isError: true` and the error's
//   message as text (not a JSON-RPC error). An unknown tool name is a
//   JSON-RPC `InvalidParams` error. A successful result is validated
//   against `outputSchema`, and an `isError` one is not.
// - Without `content`, the SDK fills in the JSON of
//   `structuredContent` as one text block; it is given here anyway, so
//   that what a client without structured output reads is ours. So an
//   answer goes out twice, as the MCP spec asks (2025-11-25, "Structured
//   Content": a tool that returns it SHOULD also return its JSON as
//   text); a tool's own limits keep it small.

import { McpServer } from "@modelcontextprotocol/server";
import type { Log } from "../log/index.js";
import { type Tool, type ToolContext, ToolFailure } from "../tools/index.js";
import { sdkLogger } from "./sdk-logger.js";

export interface McpServerDeps {
  readonly name: string;
  readonly version: string;
  readonly tools: readonly Tool[];
  readonly context: ToolContext;
  readonly log: Log;
  /** Milliseconds, for durations; `performance.now` in production. */
  readonly clock: () => number;
}

const INSTRUCTIONS =
  "Reads one person's Actual Budget, read-only: nothing here changes the budget. Each answer reads the budget as the Actual server has it at that moment. Amounts come as integer cents and as text in the budget's currency; say amounts the way the text does.";

export function createMcpServer(deps: McpServerDeps): McpServer {
  const { log } = deps;
  const server = new McpServer(
    { name: deps.name, version: deps.version },
    {
      instructions: INSTRUCTIONS,
      // The tools never change while it runs, and nothing announces a
      // change: the SDK would say otherwise by default (`listChanged ??
      // true`, `setToolRequestHandlers`).
      capabilities: { tools: { listChanged: false } },
      logger: sdkLogger(log),
    },
  );
  for (const tool of deps.tools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input,
        outputSchema: tool.output,
        annotations: { title: tool.title, ...tool.hints },
      },
      async (input: unknown) => {
        const started = deps.clock();
        const durationMs = () => Math.round(deps.clock() - started);
        try {
          const answer = await tool.run(input, deps.context);
          log.write({
            level: "info",
            event: "tool",
            tool: tool.name,
            outcome: "ok",
            durationMs: durationMs(),
          });
          return {
            content: [{ type: "text", text: JSON.stringify(answer) }],
            structuredContent: answer,
          };
        } catch (thrown) {
          const failure =
            thrown instanceof ToolFailure
              ? thrown
              : new ToolFailure(
                  "internal-error",
                  "The tool failed unexpectedly.",
                );
          log.write({
            level: "warn",
            event: "tool",
            tool: tool.name,
            outcome: "failed",
            code: failure.code,
            durationMs: durationMs(),
          });
          return {
            isError: true,
            content: [
              { type: "text", text: `${failure.code}: ${failure.message}` },
            ],
          };
        }
      },
    );
  }
  return server;
}
