// The questions that connect a budget: Actual's address, a key, which of the
// key's budgets. Nobody has to find a Sync ID: the key gives it.

import type { ListedBudget } from "../../actual/types.js";
import { budgetId, budgetName } from "../../principals/budget-names.js";
import type { PrincipalBudget } from "../../principals/map.js";
import { addressProblem, type FoundActual } from "./address.js";
import type { Questions } from "./questions.js";
import { askKey, type Checks, openBudget, tried } from "./try-budget.js";

export interface ConnectDeps {
  readonly ask: Questions;
  readonly find: (address: string) => Promise<FoundActual>;
  readonly checksFor: (serverUrl: string) => Checks;
}

/** A budget that opened; its name in Actual, when it can be one here. */
export interface Connected {
  readonly budget: Omit<PrincipalBudget, "name">;
  readonly nameInActual: string | undefined;
}

const HOW_TO_MAKE_A_KEY =
  "Now make an API key. In Actual, open the budget you want to ask about.\nGo to Settings, General. Under Security, API keys, choose Add key, then Create key.";

/** `present`: the budgets that are there already, which aren't offered. */
export async function connectBudget(
  deps: ConnectDeps,
  present: readonly PrincipalBudget[],
): Promise<Connected> {
  const { ask } = deps;
  const serverUrl = await askAddress(deps, present[0]?.serverUrl);
  const checks = deps.checksFor(serverUrl);
  ask.note(HOW_TO_MAKE_A_KEY);
  const taken = new Set(present.map(({ syncId }) => budgetId(syncId)));
  const { apiKey, budgets } = await askNewKey(ask, checks, serverUrl, taken);
  const { name, syncId, encrypted } = await askWhich(ask, budgets);
  const opened = await openBudget(ask, checks, {
    serverUrl,
    syncId,
    label: shown(name),
    apiKey,
    encryptionPassword: encrypted ? null : undefined,
  });
  return {
    budget: {
      serverUrl,
      syncId,
      apiKey: { value: opened.apiKey },
      ...(opened.encryptionPassword === undefined
        ? {}
        : { encryptionPassword: { value: opened.encryptionPassword } }),
      writes: false,
    },
    nameInActual: budgetName(name.trim()) ?? undefined,
  };
}

export async function askAddress(
  { ask, find }: ConnectDeps,
  initial: string | undefined,
): Promise<string> {
  for (;;) {
    const typed = await ask.text({
      message: "Actual's address, as you open it in your browser",
      placeholder: "https://actual.example.com",
      initial,
      problem: addressProblem,
    });
    const found = await ask.working(
      "Looking for Actual",
      () => find(typed),
      (result) =>
        result.ok
          ? `Found Actual${result.version === null ? "" : ` ${result.version}`} at ${result.serverUrl}`
          : "No Actual there",
    );
    if (found.ok) {
      if (isInClear(found.serverUrl)) {
        ask.note(
          "That address starts with http://, so your key and your budget cross the network unencrypted. That is fine only on a network you trust.",
        );
      }
      return found.serverUrl;
    }
    ask.problem(found.problem);
    initial = typed;
  }
}

/** Over plain HTTP, to another computer. */
function isInClear(serverUrl: string): boolean {
  const { protocol, hostname } = new URL(serverUrl);
  return (
    protocol === "http:" &&
    !/^(localhost|.*\.localhost|127(\.\d+){3}|\[::1\])$/.test(hostname)
  );
}

async function askNewKey(
  ask: Questions,
  checks: Checks,
  serverUrl: string,
  taken: ReadonlySet<string>,
) {
  for (;;) {
    const apiKey = await askKey(ask, serverUrl);
    const outcome = await tried(ask, ["auth-failed"], () =>
      ask.working(
        "Checking the key",
        () => checks.list(apiKey),
        () => "Actual accepts the key",
      ),
    );
    if ("wrong" in outcome) continue;
    const all = outcome.result;
    const budgets = all.filter(({ syncId }) => !taken.has(budgetId(syncId)));
    if (budgets.length > 0) return { apiKey, budgets };
    ask.problem(
      all.length > 0
        ? "This key opens only a budget that is here already. Open the other one in Actual, and make a key there."
        : "This key opens no budget. Open your budget in Actual, and make a key there.",
    );
  }
}

async function askWhich(
  ask: Questions,
  budgets: readonly ListedBudget[],
): Promise<ListedBudget> {
  const [only] = budgets;
  if (only !== undefined && budgets.length === 1) return only;
  const syncId = await ask.choose(
    "This key opens several budgets. Which one?",
    budgets.map((budget) => ({
      value: budget.syncId,
      label: shown(budget.name),
      hint: `Sync ID ${budget.syncId}`,
    })),
  );
  const chosen = budgets.find((budget) => budget.syncId === syncId);
  if (chosen === undefined) throw new Error("not one of the choices");
  return chosen;
}

/** A name its owner chose, as one line of the terminal. */
const shown = (name: string) =>
  name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").trim() || "a budget with no name";
