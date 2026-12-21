// Wires the server for one person over stdio: configuration from the
// environment, the adapter in this process, a check that the budget
// opens, the tools, MCP over stdio, the log on stderr. `configure` and
// `launch` do the wiring from what they are given, so a test hands in
// fakes; `main` gives them the real things and owns the process: the
// startup sweep of stale budget copies, the exit handlers and the exits.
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
import {
  ConfigError,
  connectionFromEnv,
  forgetEnv,
  unreadVariables,
} from "./config.js";
import { type Log, streamLog } from "./log/index.js";
import { checkBudget } from "./startup-check.js";
import { budgetAccess, TOOLS } from "./tools/index.js";
import { createMcpServer } from "./transport/mcp-server.js";
import { serveOverStdio } from "./transport/stdio.js";

const NAME = "actual-budget-mcp";

export interface ConfigureDeps {
  /** Read once, then the variables read are removed from it. */
  readonly env: Record<string, string | undefined>;
  readonly log: Log;
  readonly createSource: (connection: ActualConnection) => BudgetSource;
}

export interface LaunchDeps {
  readonly log: Log;
  readonly version: string;
  readonly serve: typeof serveOverStdio;
  readonly clock: () => number;
  /** The startup check; `checkBudget` in production. */
  readonly check: typeof checkBudget;
}

export interface Started {
  close(): Promise<void>;
}

/**
 * Reads the configuration and makes the person's budget source, or
 * logs why not and returns null. Touches no network.
 */
export function configure(deps: ConfigureDeps): BudgetSource | null {
  const { log } = deps;
  for (const message of unreadVariables(deps.env)) {
    log.write({ level: "warn", event: "start", message });
  }
  try {
    return deps.createSource(connectionFromEnv(deps.env));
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
}

/**
 * Checks that the budget opens, then serves; or logs why not and
 * returns null, having served nothing.
 */
export async function launch(
  source: BudgetSource,
  deps: LaunchDeps,
): Promise<Started | null> {
  const { log } = deps;
  const began = deps.clock();
  const failure = await deps.check(source);
  const durationMs = Math.round(deps.clock() - began);
  if (failure !== null) {
    log.write({
      level: "error",
      event: "start",
      outcome: "failed",
      code: failure.code,
      durationMs,
      message: failure.message,
    });
    return null;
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
  log.write({ level: "info", event: "start", outcome: "ok", durationMs });
  return { close: () => handle.close() };
}

function packageVersion(): string {
  // ../package.json from both src/ and dist/.
  const manifest = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as { version?: unknown };
  return typeof manifest.version === "string" ? manifest.version : "0.0.0";
}

export async function main(): Promise<void> {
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
  const source = configure({
    env: process.env,
    log,
    createSource: (connection) =>
      createLocalBudgetSource(connection, { tempRoot }),
  });
  if (source === null) {
    process.exitCode = 1;
    return;
  }

  // On a signal or a crash, the budget's copy goes first, synchronously,
  // even mid-read. Installed before the startup check, which downloads a
  // copy too. Neither the error's text nor its stack is logged: Actual's
  // may name a URL or a path.
  //
  // The exit itself waits for stderr to take the log: stderr is a pipe
  // to the client, and on macOS a pipe is written asynchronously, so an
  // immediate exit can cut the last line. Until then (a second at most)
  // the handlers stay installed and do nothing more, so a later error
  // never reaches Node's default handler, which would print it.
  let exiting = false;
  const exitNow = (code: number) => {
    if (exiting) return;
    exiting = true;
    source.dispose();
    process.exitCode = code;
    setTimeout(() => process.exit(code), 1000);
    process.stderr.write("", () => process.exit(code));
  };
  const onSignal = () => {
    if (exiting) return;
    log.write({ level: "info", event: "stop" });
    exitNow(0);
  };
  const onCrash = () => {
    if (exiting) return;
    log.write({
      level: "error",
      event: "crash",
      message: "An unexpected error stopped the server.",
    });
    exitNow(1);
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  process.on("uncaughtException", onCrash);
  process.on("unhandledRejection", onCrash);

  const started = await launch(source, {
    log,
    version: packageVersion(),
    serve: serveOverStdio,
    clock: () => performance.now(),
    check: checkBudget,
  });
  // The check failed: a timed-out open may still hold the process, so
  // exit rather than wait for it.
  if (started === null) exitNow(1);
}
