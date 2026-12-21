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
  startTimeoutMsFromEnv,
  unreadVariables,
} from "./config.js";
import { type Log, type LogEntry, streamLog } from "./log/index.js";
import { syncStderr } from "./log/stderr.js";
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

/** What `configure` made: the person's budget source, and the check's limit. */
export interface Configured {
  readonly source: BudgetSource;
  readonly checkTimeoutMs: number;
}

export interface LaunchDeps {
  readonly log: Log;
  readonly version: string;
  readonly serve: typeof serveOverStdio;
  readonly clock: () => number;
  /** The startup check: `checkBudget` with the configured limit in production. */
  readonly check: (source: BudgetSource) => ReturnType<typeof checkBudget>;
}

export interface Started {
  close(): Promise<void>;
}

/**
 * Reads the configuration and makes the person's budget source, or
 * logs why not and returns null. Touches no network.
 */
export function configure(deps: ConfigureDeps): Configured | null {
  const { log } = deps;
  for (const message of unreadVariables(deps.env)) {
    log.write({ level: "warn", event: "start", message });
  }
  try {
    const connection = connectionFromEnv(deps.env);
    const checkTimeoutMs = startTimeoutMsFromEnv(deps.env);
    return { source: deps.createSource(connection), checkTimeoutMs };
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
  const log = streamLog(syncStderr);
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
  const configured = configure({
    env: process.env,
    log,
    createSource: (connection) =>
      createLocalBudgetSource(connection, { tempRoot }),
  });
  if (configured === null) {
    process.exitCode = 1;
    return;
  }
  const { source, checkTimeoutMs } = configured;

  // On a signal, a crash or a failed check, everything happens in one
  // tick, synchronously: the budget's copy is removed, the line is
  // logged (the log writes stderr synchronously, log/stderr.ts), and the
  // process exits. Nothing else runs in between, so Actual's library
  // can't write into the copy, or make it again, after it is removed.
  // Installed before the startup check, which downloads a copy too.
  // Neither the error's text nor its stack is logged: Actual's may name
  // a URL or a path. A second signal or error does nothing, and never
  // reaches Node's default handler, which would print it.
  let exiting = false;
  const exitNow = (code: number, entry?: LogEntry) => {
    if (exiting) return;
    exiting = true;
    source.dispose();
    if (entry !== undefined) log.write(entry);
    process.exit(code);
  };
  const onSignal = () => exitNow(0, { level: "info", event: "stop" });
  const onCrash = () =>
    exitNow(1, {
      level: "error",
      event: "crash",
      message: "An unexpected error stopped the server.",
    });
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  process.on("uncaughtException", onCrash);
  process.on("unhandledRejection", onCrash);

  const started = await launch(source, {
    log,
    version: packageVersion(),
    serve: serveOverStdio,
    clock: () => performance.now(),
    check: (checking) => checkBudget(checking, checkTimeoutMs),
  });
  // The check failed: a timed-out open may still hold the process, so
  // exit rather than wait for it.
  if (started === null) exitNow(1);
}
