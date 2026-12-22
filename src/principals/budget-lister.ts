// Asks which budgets a key opens, in a worker of its own (decision 0007):
// the key isn't anyone's yet, so there is no source to ask. The worker
// ends with its answer, and an answer is heard once it is gone; one that
// takes too long is killed.

import { ActualError } from "../actual/errors.js";
import type { ListedBudget } from "../actual/types.js";
import type { Log } from "../log/index.js";
import type { WorkerHandle } from "./fork.js";
import { fromWire, type ListSpec, parseFromWorker } from "./protocol.js";

export interface BudgetListerDeps {
  readonly spawn: () => WorkerHandle;
  /** Where the worker makes its directory; `sweep` cleans it. */
  readonly tempRoot: string;
  /** How long an answer may take, the worker's start included. */
  readonly timeoutMs: number;
  /** How long a worker that answered gets to end before SIGKILL. */
  readonly endGraceMs?: number;
  readonly sweep: () => number;
}

export interface BudgetLister {
  /** Rejects with an ActualError. `log` names whoever asks. */
  list(
    asked: Omit<ListSpec, "tempRoot">,
    log: Log,
  ): Promise<readonly ListedBudget[]>;
  /** Kills what is being asked, and waits until it is gone. */
  stop(): Promise<void>;
}

export function createBudgetLister(deps: BudgetListerDeps): BudgetLister {
  const { tempRoot, timeoutMs, endGraceMs = 2000 } = deps;
  /** Every worker not yet gone. */
  const alive = new Map<WorkerHandle, Promise<unknown>>();
  let stopped = false;

  const ask = (spec: ListSpec, log: Log) =>
    new Promise<readonly ListedBudget[]>((resolve, reject) => {
      const worker = deps.spawn();
      const kill = () => worker.kill("SIGKILL");
      // What to say once it is gone; when nothing was heard, that it failed.
      let settle = () => reject(new ActualError("worker-failed"));
      let timer = setTimeout(() => {
        settle = () => reject(new ActualError("timeout"));
        kill();
      }, timeoutMs);
      const heard = (then: () => void) => {
        settle = then;
        clearTimeout(timer);
        timer = setTimeout(kill, endGraceMs);
      };
      worker.onMessage((raw) => {
        const message = parseFromWorker(raw);
        if (message?.type === "budgets") {
          heard(() => resolve(message.budgets));
        } else if (message?.type === "init-failed") {
          heard(() => reject(fromWire(message.error)));
        }
      });
      worker.onOutput((count) =>
        log.write({
          level: "warn",
          event: "worker",
          code: "worker-output",
          count,
          message:
            "The worker wrote to stderr (Actual's library, likely); its text is not logged.",
        }),
      );
      alive.set(worker, gone(worker));
      worker.onExit(() => {
        clearTimeout(timer);
        alive.delete(worker);
        deps.sweep();
        settle();
      });
      worker.hold(true);
      if (!worker.send({ type: "list-budgets", spec })) kill();
    });

  return {
    async list(asked, log) {
      if (stopped) throw new ActualError("closed");
      return ask({ ...asked, tempRoot }, log);
    },
    async stop() {
      stopped = true;
      for (const worker of alive.keys()) worker.kill("SIGKILL");
      await Promise.all(alive.values());
    },
  };
}

const gone = (worker: WorkerHandle) =>
  new Promise<void>((resolve) => worker.onExit(resolve));
