// A person's worker process: forked by the main process, one per
// principal (decision 0007). The only process that loads Actual's
// library and holds a person's credential and decrypted copy. Wires
// the worker's loop (principals/worker-loop.ts) to the adapter, the
// file system and the IPC channel, and owns the process's exits.
//
// Every exit removes the copy first, in the same tick, as phase 3's
// main process did: on SIGTERM or SIGINT, when the main process goes
// away (`disconnect`), and on a crash. Nothing is printed: stdout is
// ignored by the main process, and stderr is its log, where only the
// main process writes (the error's text could name a URL or a path).

import { readFileSync } from "node:fs";
import { createLocalBudgetSource } from "./actual/index.js";
import type { FromWorker } from "./principals/protocol.js";
import { createWorkerLoop } from "./principals/worker-loop.js";

const send = process.send?.bind(process);
if (send === undefined) {
  // Run by hand, not forked: there is nobody to serve.
  process.exit(2);
}

const loop = createWorkerLoop({
  send: (message: FromWorker) => {
    // A closed channel means the main process is gone: `disconnect`
    // ends this process.
    send(message, undefined, undefined, () => undefined);
  },
  readFile: (path) => readFileSync(path, "utf8"),
  makeSource: (connection, tempRoot) =>
    createLocalBudgetSource(connection, { tempRoot }),
});

let exiting = false;
const exitNow = (code: number) => {
  if (exiting) return;
  exiting = true;
  loop.dispose();
  process.exit(code);
};

process.on("SIGTERM", () => exitNow(0));
process.on("SIGINT", () => exitNow(0));
process.on("disconnect", () => exitNow(0));
process.on("uncaughtException", () => exitNow(1));
process.on("unhandledRejection", () => exitNow(1));
process.on("message", (message) => {
  loop.handle(message).catch(() => exitNow(1));
});
