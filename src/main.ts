// Wires the server for one person over stdio: configuration from the
// environment, the adapter in this process, the tools, MCP over stdio,
// the log on stderr. The only module that reads the environment or
// picks the implementations; everything below gets them passed in.
//
// Loaded by index.ts after the Node version check, since loading it
// loads Actual's library.

import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { ActualError, createLocalBudgetSource } from "./actual/index.js";
import { ConfigError, connectionFromEnv, forgetEnv } from "./config.js";
import { streamLog } from "./log/index.js";
import { budgetAccess, TOOLS } from "./tools/index.js";
import { createMcpServer } from "./transport/mcp-server.js";
import { serveOverStdio } from "./transport/stdio.js";

const NAME = "actual-budget-mcp";

function packageVersion(): string {
  // ../package.json from both src/ and dist/.
  const manifest = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as { version?: unknown };
  return typeof manifest.version === "string" ? manifest.version : "0.0.0";
}

export function main(): void {
  const log = streamLog(process.stderr);
  let source: ReturnType<typeof createLocalBudgetSource>;
  try {
    source = createLocalBudgetSource(connectionFromEnv(process.env));
  } catch (thrown) {
    // Both carry fixed messages that name no value.
    const message =
      thrown instanceof ConfigError || thrown instanceof ActualError
        ? thrown.message
        : "The configuration could not be read.";
    log.write({ level: "error", event: "start", outcome: "failed", message });
    process.exitCode = 1;
    return;
  }
  forgetEnv(process.env);

  const context = { budget: budgetAccess(source) };
  const version = packageVersion();
  const handle = serveOverStdio(
    () =>
      createMcpServer({
        name: NAME,
        version,
        tools: TOOLS,
        context,
        log,
        clock: () => performance.now(),
      }),
    log,
  );
  log.write({ level: "info", event: "start", outcome: "ok" });

  const stop = () => {
    log.write({ level: "info", event: "stop" });
    void handle.close().finally(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
