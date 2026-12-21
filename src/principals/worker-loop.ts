// What a worker does with the messages it gets, as plain logic over
// what it is given: how to send, how to read a secret file, and how to
// make the budget source (the adapter, in src/worker.ts). It never
// imports Actual's library, so it is tested with fakes.
//
// On `init` it reads the person's secrets itself (decision 0007) and
// makes their source; then it answers calls, one at a time, in order.

import { ActualError } from "../actual/errors.js";
import type {
  ActualConnection,
  BudgetReader,
  BudgetSource,
} from "../actual/types.js";
import type { SecretRef } from "./map.js";
import {
  type FromWorker,
  parseToWorker,
  type ToWorker,
  toWire,
  type WorkerSpec,
} from "./protocol.js";

export interface WorkerLoopDeps {
  send(message: FromWorker): void;
  /** A secret file's whole text; throws if it can't be read. */
  readFile(path: string): string;
  makeSource(connection: ActualConnection, tempRoot: string): BudgetSource;
}

export interface WorkerLoop {
  /** Handles one message; resolves once it is answered. */
  handle(message: unknown): Promise<void>;
  /** Ends the source at once, removing its copy (for an exit). */
  dispose(): void;
}

/**
 * A secret's text. An API key is trimmed, as configuration trims one; an
 * encryption password loses one final line break only, which editors
 * and `echo` add: other spaces may be part of it.
 */
function secretOf(
  ref: SecretRef,
  kind: "api key" | "encryption password",
  readFile: (path: string) => string,
): string {
  if ("value" in ref) return ref.value;
  let text: string;
  try {
    text = readFile(ref.file);
  } catch {
    throw new ActualError("credential-unreadable", {
      reason: `The ${kind} file could not be read.`,
    });
  }
  const secret = kind === "api key" ? text.trim() : text.replace(/\r?\n$/, "");
  if (secret === "") {
    throw new ActualError("credential-unreadable", {
      reason: `The ${kind} file is empty.`,
    });
  }
  return secret;
}

function connectionOf(
  spec: WorkerSpec,
  readFile: (path: string) => string,
): ActualConnection {
  const key = secretOf(spec.apiKey, "api key", readFile);
  const encryptionPassword =
    spec.encryptionPassword === undefined
      ? undefined
      : secretOf(spec.encryptionPassword, "encryption password", readFile);
  return {
    serverUrl: spec.serverUrl,
    credential: { kind: "api-key", key },
    syncId: spec.syncId,
    ...(encryptionPassword === undefined ? {} : { encryptionPassword }),
  };
}

export function createWorkerLoop(deps: WorkerLoopDeps): WorkerLoop {
  let source: BudgetSource | undefined;
  let reader: BudgetReader | undefined;
  let queue: Promise<void> = Promise.resolve();

  const call = async (
    message: Extract<ToWorker, { type: "call" }>,
  ): Promise<unknown> => {
    if (source === undefined) throw new ActualError("closed");
    if (message.method === "open") {
      if (reader !== undefined) throw new ActualError("already-open");
      reader = await source.open();
      return null;
    }
    if (message.method === "close") {
      const closing = reader;
      reader = undefined;
      await closing?.close();
      return null;
    }
    if (reader === undefined) throw new ActualError("closed");
    switch (message.method) {
      case "accounts":
        return reader.accounts();
      case "accountTotals":
        return reader.accountTotals();
      case "format":
        return reader.format();
      case "transactions":
        // parseToWorker guarantees a range for this method.
        return reader.transactions(message.range ?? { start: "", end: "" });
    }
  };

  const handleOne = async (raw: unknown): Promise<void> => {
    const message = parseToWorker(raw);
    if (message === null) return;
    if (message.type === "init") {
      if (source !== undefined) return;
      try {
        source = deps.makeSource(
          connectionOf(message.spec, deps.readFile),
          message.spec.tempRoot,
        );
        deps.send({ type: "ready" });
      } catch (thrown) {
        deps.send({ type: "init-failed", error: toWire(thrown) });
      }
      return;
    }
    try {
      const value = await call(message);
      deps.send({ type: "result", id: message.id, value });
    } catch (thrown) {
      deps.send({ type: "error", id: message.id, error: toWire(thrown) });
    }
  };

  return {
    handle(raw) {
      const run = () => handleOne(raw);
      const done = queue.then(run, run);
      queue = done.catch(() => undefined);
      return done;
    },
    dispose() {
      source?.dispose();
    },
  };
}
