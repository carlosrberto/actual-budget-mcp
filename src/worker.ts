// A person's worker process: forked by the main process, one per
// principal and per read (decisions 0007 and 0010). The only process
// that loads Actual's library and holds a person's credential and
// decrypted copy. Wires the worker's loop (principals/worker-loop.ts)
// to the adapter, the file system and the IPC channel, and owns the
// process's exits.
//
// Every exit removes the copy first, in the same tick, so no code runs
// after it: when the read is closed (`finish`), on SIGTERM, SIGINT or
// SIGHUP, when the main process goes away (`disconnect`), and on a
// crash. Nothing is printed on purpose: stdout is ignored, and stderr
// is piped to the main process, which logs only how many lines came
// (decision 0009), since the library's text can name a path.

import { readFileSync } from "node:fs";
import { createBudgetList, createLocalBudgetSource } from "./actual/index.js";
import type { FromWorker } from "./principals/protocol.js";
import { createWorkerLoop } from "./principals/worker-loop.js";

const send = process.send?.bind(process);
if (send === undefined) {
  // Run by hand, not forked: there is nobody to serve.
  process.exit(2);
}

const loop = createWorkerLoop({
  send: (message: FromWorker, sent?: () => void) => {
    // A closed channel means the main process is gone: `disconnect`
    // ends this process.
    send(message, undefined, undefined, () => sent?.());
  },
  finish: () => exitNow(0),
  readFile: (path) => readFileSync(path, "utf8"),
  makeSource: (connection, tempRoot, writes) =>
    createLocalBudgetSource(connection, { tempRoot, writes }),
  makeList: (connection, tempRoot) =>
    createBudgetList(connection, { tempRoot }),
});

let exiting = false;
function exitNow(code: number): void {
  if (exiting) return;
  exiting = true;
  loop.dispose();
  process.exit(code);
}

process.on("SIGTERM", () => exitNow(0));
process.on("SIGINT", () => exitNow(0));
// A closed terminal hangs up the whole process group, this one too.
process.on("SIGHUP", () => exitNow(0));
process.on("disconnect", () => exitNow(0));
process.on("uncaughtException", () => exitNow(1));
process.on("unhandledRejection", () => exitNow(1));
process.on("message", (message) => {
  loop.handle(message).catch(() => exitNow(1));
});
