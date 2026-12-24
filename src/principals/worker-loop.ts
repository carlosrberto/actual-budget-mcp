// What a worker does with the messages it gets, as plain logic over
// what it is given: how to send, how to read a secret file, and how to
// make the budget source (the adapter, in src/worker.ts). It never
// imports Actual's library, so it is tested with fakes.
//
// On `init` it reads the person's secrets itself (decision 0007) and
// makes their source; then it answers calls, one at a time, in order.
//
// A worker serves one open (decision 0010). Its `close` is answered
// first and then the worker ends (`finish`): the copy is removed and
// the process exits in one tick, so nothing Actual's library still has
// under way (a write it didn't await) runs against a removed copy. The
// adapter's own close, which removes the copy while the process lives
// on, is never called here. A failed open ends the worker the same way,
// once its error has left.
//
// Or a worker is asked, instead of `init`, which budgets a key opens: it
// answers and ends, and never opens one.
//
// A change is taken only by a worker started for one (its spec says so,
// decision 0019). Any other opens the budget for reading, and refuses a
// change.

import { isChangeMethod } from "../actual/change-kinds/index.js";
import type { BudgetEditor, EditableSource } from "../actual/editable.js";
import { ActualError } from "../actual/errors.js";
import type {
  ActualConnection,
  BudgetList,
  BudgetReader,
  KeyConnection,
} from "../actual/types.js";
import type { SecretRef } from "./map.js";
import {
  type FromWorker,
  type ListSpec,
  parseToWorker,
  type ToWorker,
  toWire,
  type WorkerSpec,
} from "./protocol.js";

export interface WorkerLoopDeps {
  /** Sends a message; `sent`, if given, runs once it has left. */
  send(message: FromWorker, sent?: () => void): void;
  /** Ends the worker: removes the copy and exits, in one tick. */
  finish(): void;
  /** A secret file's whole text; throws if it can't be read. */
  readFile(path: string): string;
  /** `writes`: whether it may open the budget for a change. */
  makeSource(
    connection: ActualConnection,
    tempRoot: string,
    writes: boolean,
  ): EditableSource;
  makeList(connection: KeyConnection, tempRoot: string): BudgetList;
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
  let source: EditableSource | undefined;
  let budgets: BudgetList | undefined;
  let writes = false;
  let reader: BudgetReader | BudgetEditor | undefined;
  let queue: Promise<void> = Promise.resolve();
  let opened = false;
  let finished = false;

  const call = async (
    message: Extract<ToWorker, { type: "call" }>,
  ): Promise<unknown> => {
    if (source === undefined) throw new ActualError("closed");
    if (message.method === "open") {
      // One open per worker, ever: a second one would share the
      // library's state with whatever the first left under way.
      if (opened) throw new ActualError("already-open");
      opened = true;
      reader = await (writes ? source.openToEdit() : source.open());
      return null;
    }
    if (message.method === "close") {
      // Answered by `handleOne`, which then finishes the worker.
      reader = undefined;
      return null;
    }
    if (reader === undefined) throw new ActualError("closed");
    if (isChangeMethod(message.method) && !writes) {
      throw new ActualError("writes-off");
    }
    // parseToWorker checked the argument against this very method, and a
    // reader opened for a change has the changes too.
    const run = (reader as BudgetEditor)[message.method] as (
      arg: unknown,
    ) => Promise<unknown>;
    return run.call(reader, message.arg);
  };

  /** One question, one answer, and the worker ends. */
  const listBudgets = async (spec: ListSpec): Promise<void> => {
    let answer: FromWorker;
    try {
      const key = secretOf(spec.apiKey, "api key", deps.readFile);
      budgets = deps.makeList(
        { serverUrl: spec.serverUrl, credential: { kind: "api-key", key } },
        spec.tempRoot,
      );
      answer = { type: "budgets", budgets: await budgets.list() };
    } catch (thrown) {
      answer = { type: "init-failed", error: toWire(thrown) };
    }
    finished = true;
    deps.send(answer, deps.finish);
  };

  const handleOne = async (raw: unknown): Promise<void> => {
    const message = parseToWorker(raw);
    if (message === null || finished) return;
    if (message.type === "list-budgets") {
      if (source === undefined) await listBudgets(message.spec);
      return;
    }
    if (message.type === "init") {
      if (source !== undefined) return;
      try {
        writes = message.spec.writes === true;
        source = deps.makeSource(
          connectionOf(message.spec, deps.readFile),
          message.spec.tempRoot,
          writes,
        );
        deps.send({ type: "ready" });
      } catch (thrown) {
        deps.send({ type: "init-failed", error: toWire(thrown) });
      }
      return;
    }
    try {
      const value = await call(message);
      if (message.method === "close") {
        finished = true;
        deps.send({ type: "result", id: message.id, value }, deps.finish);
        return;
      }
      deps.send({ type: "result", id: message.id, value });
    } catch (thrown) {
      const error = toWire(thrown);
      // This worker's one open failed: the adapter removed the copy, so
      // the worker ends as on close, with no library code after it.
      if (message.method === "open" && opened && reader === undefined) {
        finished = true;
        deps.send({ type: "error", id: message.id, error }, deps.finish);
        return;
      }
      deps.send({ type: "error", id: message.id, error });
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
      budgets?.dispose();
    },
  };
}
