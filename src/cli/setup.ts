// Wires the `setup` command: the terminal, the home folder, the network, and
// a worker process per try of a key (decision 0010). Like the server, this
// process never loads Actual's library.

import { spawn } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sweepStaleCopies } from "../actual/copies.js";
import { syncStderr } from "../log/stderr.js";
import {
  type BudgetChecks,
  createBudgetChecks,
} from "../principals/budget-checks.js";
import { forkWorker } from "../principals/fork.js";
import type { Ran } from "./setup/add-to-app.js";
import { findActual } from "./setup/address.js";
import {
  type Command,
  homebrewLaunch,
  launchOf,
  npxLaunch,
} from "./setup/apps.js";
import { homebrewCommand } from "./setup/homebrew.js";
import { lastingNodeDir } from "./setup/node-dir.js";
import { runSetupCommand } from "./setup/setup-command.js";
import { setupStore } from "./setup/store.js";
import { terminalQuestions } from "./setup/terminal.js";
import type { Checks } from "./setup/try-budget.js";

const WORKER_ENTRY = new URL("../worker.js", import.meta.url);
/** Someone is there to see it: longer than a server's start may take. */
const TRY_TIMEOUT_MS = 60_000;
/** They answer in a second or two; one that waits for something never will. */
const APP_TIMEOUT_MS = 30_000;
/** The log is a server's: here the terminal says what happened. */
const NO_LOG = { write: () => {} };

export async function setupMain(args: readonly string[]): Promise<number> {
  const nodeDir = lastingNodeDir(process.execPath, realPath);
  // Node has resolved the links in this module's own path.
  const homebrew = homebrewCommand(fileURLToPath(import.meta.url), realPath);
  const store = setupStore(homedir());
  const made: BudgetChecks[] = [];
  try {
    return await runSetupCommand(args, {
      ask:
        process.stdin.isTTY && process.stdout.isTTY
          ? terminalQuestions({ input: process.stdin, output: process.stdout })
          : null,
      store,
      lacksNpx: homebrew === null && !existsSync(join(nodeDir, "npx")),
      launchFor: (principalId) =>
        launchOf(homebrew ? homebrewLaunch(homebrew) : npxLaunch(nodeDir), {
          principalsFile: store.principalsFile,
          principalId,
          extraCaCerts: process.env.NODE_EXTRA_CA_CERTS,
        }),
      find: (address) => findActual(address, globalThis.fetch),
      checksFor: (serverUrl) => {
        const checks = workerChecks(serverUrl);
        made.push(checks);
        return quiet(checks);
      },
      run,
      err: (text) => syncStderr.write(text),
    });
  } finally {
    await Promise.all(made.map((checks) => checks.stop()));
  }
}

function realPath(path: string): string | null {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

const workerChecks = (serverUrl: string) =>
  createBudgetChecks({
    serverUrl,
    spawn: () => forkWorker(WORKER_ENTRY, process.env),
    tempRoot: tmpdir(),
    timeoutMs: TRY_TIMEOUT_MS,
    sweep: () => sweepStaleCopies(tmpdir()),
  });

const quiet = (checks: BudgetChecks): Checks => ({
  list: (apiKey) => checks.list(apiKey, NO_LOG),
  open: (budget) => checks.open(budget, NO_LOG),
});

/** Runs an app's own command, with nothing to type into. */
function run([program, ...args]: Command): Promise<Ran> {
  return new Promise((resolve) => {
    const child = spawn(program, args, {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: APP_TIMEOUT_MS,
    });
    let output = "";
    const heard = (chunk: Buffer) => {
      output += chunk.toString("utf8");
    };
    child.stdout.on("data", heard);
    child.stderr.on("data", heard);
    // It never started: there is no such program, or it can't be run.
    child.on("error", () => resolve({ code: null, output: "" }));
    child.on("close", (code) => resolve({ code: code ?? 1, output }));
  });
}
