// Tries a credential that isn't anyone's yet, for the page where people
// enroll: which budgets its key opens, and whether one of them really
// opens. Each in a worker of its own, which ends with its answer (decision
// 0010), started and stopped as a person's are.

import type { ListedBudget } from "../actual/types.js";
import type { Log } from "../log/index.js";
import { type BudgetListerDeps, createBudgetLister } from "./budget-lister.js";
import { createWorkerSource, type WorkerSource } from "./worker-source.js";

export interface BudgetToTry {
  readonly apiKey: string;
  readonly syncId: string;
  readonly encryptionPassword?: string;
}

/** Each rejects with an ActualError. `log` names whoever asks. */
export interface BudgetChecks {
  list(apiKey: string, log: Log): Promise<readonly ListedBudget[]>;
  /** Downloads the budget and opens it, as a read does, and reads nothing. */
  open(budget: BudgetToTry, log: Log): Promise<void>;
  /** Stops what is being tried, and waits until it is gone. */
  stop(): Promise<void>;
}

export interface BudgetChecksDeps extends BudgetListerDeps {
  /** The one Actual server a credential is tried at. */
  readonly serverUrl: string;
}

export function createBudgetChecks(deps: BudgetChecksDeps): BudgetChecks {
  const { serverUrl, spawn, sweep, tempRoot, timeoutMs } = deps;
  const lister = createBudgetLister(deps);
  const opening = new Set<WorkerSource>();
  return {
    list: (apiKey, log) =>
      lister.list({ serverUrl, apiKey: { value: apiKey } }, log),
    async open({ apiKey, syncId, encryptionPassword }, log) {
      const source = createWorkerSource({
        spawn,
        sweep,
        log,
        requestTimeoutMs: timeoutMs,
        spec: () => ({
          serverUrl,
          syncId,
          tempRoot,
          apiKey: { value: apiKey },
          ...(encryptionPassword === undefined
            ? {}
            : { encryptionPassword: { value: encryptionPassword } }),
        }),
      });
      opening.add(source);
      try {
        const reader = await source.open();
        await reader.close();
      } finally {
        opening.delete(source);
        await source.stop();
      }
    },
    async stop() {
      const stopping = [...opening].map((source) => source.stop());
      await Promise.all([lister.stop(), ...stopping]);
    },
  };
}
