// Wires the server over stdio: configuration from the environment, the
// principal map and a worker process per principal (decision 0007), a
// check that the served person's budget opens, the tools, MCP over
// stdio, the log on stderr. `configure` and `launch` do the wiring from
// what they are given, so a test hands in fakes; `main` gives them the
// real things and owns the process: the startup sweep of stale budget
// copies, the exit handlers and the exits.
//
// This process never loads Actual's library: only a worker does
// (src/worker.ts), and process-boundary.test.ts walks the imports here
// to keep it so.

import { readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { performance } from "node:perf_hooks";
import { sweepStaleCopies } from "./actual/copies.js";
import { ActualError } from "./actual/errors.js";
import type { BudgetSource } from "./actual/types.js";
import {
  ConfigError,
  type ConfigFiles,
  ENV,
  forgetEnv,
  type ServerConfig,
  serverConfigFromEnv,
  unreadVariables,
} from "./config.js";
import {
  type Log,
  type LogEntry,
  streamLog,
  withPrincipal,
} from "./log/index.js";
import { syncStderr } from "./log/stderr.js";
import { forkWorker } from "./principals/fork.js";
import type { Principal } from "./principals/map.js";
import { createPrincipalPool, type PrincipalPool } from "./principals/pool.js";
import type { WorkerSpec } from "./principals/protocol.js";
import { createWorkerSource } from "./principals/worker-source.js";
import { checkBudget, type Hints, hintsFor } from "./startup-check.js";
import { budgetAccess, TOOLS } from "./tools/index.js";
import { createMcpServer } from "./transport/mcp-server.js";
import { serveOverStdio } from "./transport/stdio.js";

const NAME = "actual-budget-mcp";

/** The worker's entry, next to this file in src/ and dist/. */
const WORKER_ENTRY = new URL("./worker.js", import.meta.url);

/** The longest a stop waits for the workers before exiting anyway. */
const STOP_DEADLINE_MS = 5000;

export interface ConfigureDeps {
  /** Read once, then the variables read are removed from it. */
  readonly env: Record<string, string | undefined>;
  readonly log: Log;
  readonly files: ConfigFiles;
  /** Makes the pool from the map; no worker starts until a source opens. */
  readonly createPool: (config: ServerConfig) => PrincipalPool;
}

/** What `configure` made: the pool, the served principal's source, and the check's settings. */
export interface Configured {
  readonly pool: PrincipalPool;
  readonly principalId: string;
  readonly source: BudgetSource;
  readonly checkTimeoutMs: number;
  readonly hints: Hints;
}

const REFUSED: Record<"unknown" | "ambiguous", string> = {
  unknown: `${ENV.principal} names no principal in ${ENV.principalsFile}.`,
  ambiguous: `${ENV.principal} matches more than one principal; each id must be unique.`,
};

/**
 * Reads the configuration, makes the pool, and finds the served
 * principal's source, or logs why not and returns null. Touches no
 * network and starts no worker.
 */
export function configure(deps: ConfigureDeps): Configured | null {
  const { log } = deps;
  for (const message of unreadVariables(deps.env)) {
    log.write({ level: "warn", event: "start", message });
  }
  const failed = (message: string) => {
    log.write({ level: "error", event: "start", outcome: "failed", message });
    return null;
  };
  let config: ServerConfig;
  try {
    config = serverConfigFromEnv(deps.env, deps.files);
  } catch (thrown) {
    // Both carry fixed messages that name no value.
    return failed(
      thrown instanceof ConfigError || thrown instanceof ActualError
        ? thrown.message
        : "The configuration could not be read.",
    );
  } finally {
    forgetEnv(deps.env);
  }
  const pool = deps.createPool(config);
  const answer = pool.sourceFor(config.principalId);
  if (!answer.ok) return failed(REFUSED[answer.reason]);
  return {
    pool,
    principalId: answer.principal.id,
    source: answer.source,
    checkTimeoutMs: config.checkTimeoutMs,
    hints: hintsFor(config.form),
  };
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

const FILES: ConfigFiles = {
  readText: (path) => readFileSync(path, "utf8"),
  isFile: (path) => {
    try {
      return statSync(path).isFile();
    } catch {
      return false;
    }
  },
};

/** What a principal's worker is sent: its secrets as refs, never read here when they are files. */
function specOf(principal: Principal, tempRoot: string): WorkerSpec {
  return {
    serverUrl: principal.serverUrl,
    syncId: principal.syncId,
    apiKey: principal.apiKey,
    ...(principal.encryptionPassword === undefined
      ? {}
      : { encryptionPassword: principal.encryptionPassword }),
    tempRoot,
  };
}

export async function main(): Promise<void> {
  const log = streamLog(syncStderr);
  const tempRoot = tmpdir();
  const sweep = () => sweepStaleCopies(tempRoot);
  const swept = sweep();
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
    files: FILES,
    createPool: (config) =>
      createPrincipalPool(config.map, (principal) =>
        createWorkerSource({
          spawn: () => forkWorker(WORKER_ENTRY, process.env),
          spec: specOf(principal, tempRoot),
          requestTimeoutMs: config.readTimeoutMs,
          sweep,
          log: withPrincipal(log, principal.id),
        }),
      ),
  });
  if (configured === null) {
    process.exitCode = 1;
    return;
  }
  const { pool, source, checkTimeoutMs, hints } = configured;
  const served = withPrincipal(log, configured.principalId);

  // On a signal, a crash or a failed check: stop every worker (each
  // removes its copy as it ends; a killed one's is swept), sweep once
  // more, log, exit. This process holds no copy, so the stop can wait
  // for the workers, up to a deadline. Neither an error's text nor its
  // stack is logged: it may name a URL or a path. A second signal or
  // error does nothing, and never reaches Node's default handler, which
  // would print it.
  let exiting = false;
  const exitAfterStop = (code: number, entry?: LogEntry) => {
    if (exiting) return;
    exiting = true;
    const finish = () => {
      sweep();
      if (entry !== undefined) log.write(entry);
      process.exit(code);
    };
    setTimeout(finish, STOP_DEADLINE_MS);
    pool.stop().then(finish, finish);
  };
  const onSignal = () => exitAfterStop(0, { level: "info", event: "stop" });
  const onCrash = () =>
    exitAfterStop(1, {
      level: "error",
      event: "crash",
      message: "An unexpected error stopped the server.",
    });
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  // A closed terminal hangs up the whole process group: the workers
  // stop on it too, and this process stops them all.
  process.on("SIGHUP", onSignal);
  process.on("uncaughtException", onCrash);
  process.on("unhandledRejection", onCrash);

  const started = await launch(source, {
    log: served,
    version: packageVersion(),
    serve: serveOverStdio,
    clock: () => performance.now(),
    check: (checking) => checkBudget(checking, checkTimeoutMs, hints),
  });
  // The check failed: a timed-out open may still hold its worker.
  if (started === null) exitAfterStop(1);
}
