// Wires the server for one person over stdio: configuration from the
// environment, the adapter in this process, the tools, MCP over stdio,
// the log on stderr. `start` does the wiring from what it is given, so
// a test hands in fakes; `main` gives it the real things and owns the
// process: the startup sweep of stale budget copies and the exits.
//
// Loaded by index.ts after the Node version check, since loading it
// loads Actual's library.

import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { performance } from "node:perf_hooks";
import {
  type ActualConnection,
  ActualError,
  type BudgetSource,
  createLocalBudgetSource,
  sweepStaleCopies,
} from "./actual/index.js";
import { ConfigError, connectionFromEnv, forgetEnv } from "./config.js";
import { type Log, streamLog } from "./log/index.js";
import { budgetAccess, TOOLS } from "./tools/index.js";
import { createMcpServer } from "./transport/mcp-server.js";
import { serveOverStdio } from "./transport/stdio.js";

const NAME = "actual-budget-mcp";

export interface StartDeps {
  /** Read once, then the variables read are removed from it. */
  readonly env: Record<string, string | undefined>;
  readonly log: Log;
  readonly version: string;
  readonly createSource: (connection: ActualConnection) => BudgetSource;
  readonly serve: typeof serveOverStdio;
  readonly clock: () => number;
}

export interface Started {
  readonly source: BudgetSource;
  close(): Promise<void>;
}

/** Wires and starts the server, or logs why not and returns null. */
export function start(deps: StartDeps): Started | null {
  const { log } = deps;
  let source: BudgetSource;
  try {
    source = deps.createSource(connectionFromEnv(deps.env));
  } catch (thrown) {
    // Both carry fixed messages that name no value.
    const message =
      thrown instanceof ConfigError || thrown instanceof ActualError
        ? thrown.message
        : "The configuration could not be read.";
    log.write({ level: "error", event: "start", outcome: "failed", message });
    return null;
  } finally {
    forgetEnv(deps.env);
  }
  const context = { budget: budgetAccess(source) };
  const handle = deps.serve(
    () =>
      createMcpServer({
        name: NAME,
        version: deps.version,
        tools: TOOLS,
        context,
        log,
        clock: deps.clock,
      }),
    log,
  );
  log.write({ level: "info", event: "start", outcome: "ok" });
  return { source, close: () => handle.close() };
}

function packageVersion(): string {
  // ../package.json from both src/ and dist/.
  const manifest = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as { version?: unknown };
  return typeof manifest.version === "string" ? manifest.version : "0.0.0";
}

export function main(): void {
  const log = streamLog(process.stderr);
  const tempRoot = tmpdir();
  const swept = sweepStaleCopies(tempRoot);
  if (swept > 0) {
    log.write({
      level: "warn",
      event: "sweep",
      count: swept,
      message: "Removed budget copies a stopped run left behind.",
    });
  }
  const started = start({
    env: process.env,
    log,
    version: packageVersion(),
    createSource: (connection) =>
      createLocalBudgetSource(connection, { tempRoot }),
    serve: serveOverStdio,
    clock: () => performance.now(),
  });
  if (started === null) {
    process.exitCode = 1;
    return;
  }

  // On a signal or a crash, the budget's copy goes first, synchronously,
  // even mid-read: nothing else runs before the exit. Neither the
  // error's text nor its stack is logged: Actual's may name a URL or a
  // path.
  const exitNow = (code: number) => {
    started.source.dispose();
    process.exit(code);
  };
  const onSignal = () => {
    log.write({ level: "info", event: "stop" });
    exitNow(0);
  };
  const onCrash = () => {
    log.write({
      level: "error",
      event: "crash",
      message: "An unexpected error stopped the server.",
    });
    exitNow(1);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  process.once("uncaughtException", onCrash);
  process.once("unhandledRejection", onCrash);
}
