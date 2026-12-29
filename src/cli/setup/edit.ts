// Changes to the budgets of one user: add, change, remove. Each is a function
// from the budgets there are to the ones there should be, or null when the
// user changed their mind; saving them is setup-command.ts's.

import {
  budgetName,
  NAME_RULE,
  nameKey,
} from "../../principals/budget-names.js";
import type { PrincipalBudget, SecretRef } from "../../principals/map.js";
import { askAddress, type ConnectDeps, connectBudget } from "./connect.js";
import type { Choice, Questions } from "./questions.js";
import type { Store } from "./store.js";
import { openBudget } from "./try-budget.js";

export type Budgets = readonly PrincipalBudget[];

export interface EditDeps extends ConnectDeps {
  readonly secret: Store["secret"];
}

/** A budget as the user knows it. */
export const labelOf = ({ name, syncId }: PrincipalBudget) =>
  name ?? `the budget ${syncId}`;

const replaced = (all: Budgets, old: PrincipalBudget, by: PrincipalBudget) =>
  all.map((budget) => (budget === old ? by : budget));

export async function addBudget(
  deps: EditDeps,
  budgets: Budgets,
): Promise<Budgets> {
  const { budget, nameInActual } = await connectBudget(deps, budgets);
  // The only one needs no name.
  if (budgets.length === 0) return [{ name: null, ...budget }];
  const name = await askName(
    deps.ask,
    "A name for it, to tell your AI app which budget you mean",
    nameInActual,
    budgets,
  );
  const [first] = budgets;
  if (first === undefined || first.name !== null) {
    return [...budgets, { name, ...budget }];
  }
  const firstName = await askName(
    deps.ask,
    "And a name for the budget you had",
    undefined,
    [{ name, ...budget }],
  );
  return [
    { ...first, name: firstName },
    { name, ...budget },
  ];
}

export async function removeBudget(
  { ask }: EditDeps,
  budgets: Budgets,
): Promise<Budgets | null> {
  const budget = await askWhich(
    ask,
    "Which one do you want to remove?",
    budgets,
  );
  if (budget === null) return null;
  ask.note(
    "This removes it from here, with the key that setup saved. Nothing changes in Actual: revoke the key there too, if you no longer need it.",
  );
  return (await ask.yes(`Remove ${labelOf(budget)}?`, false))
    ? budgets.filter((other) => other !== budget)
    : null;
}

type Value = "name" | "key" | "password" | "address" | "writes" | "other";

const BACK = { value: "back", label: "Back" } as const;

export async function changeBudget(
  deps: EditDeps,
  budgets: Budgets,
): Promise<Budgets | null> {
  const budget = await askWhich(
    deps.ask,
    "Which one do you want to change?",
    budgets,
  );
  if (budget === null) return null;
  const value = await deps.ask.choose(
    `What do you want to change in ${labelOf(budget)}?`,
    choicesFor(budget, budgets),
  );
  if (value === "back") return null;
  const changed = await CHANGE[value](deps, budget, budgets);
  return changed === null ? null : replaced(budgets, budget, changed);
}

function choicesFor(
  { name, writes, serverUrl, encryptionPassword }: PrincipalBudget,
  budgets: Budgets,
): Choice<Value | "back">[] {
  return [
    ...(name === null
      ? []
      : [{ value: "name", label: "Its name", hint: name } as const]),
    { value: "key", label: "Its API key" },
    // Encrypted since then? Opening it with another key asks for one.
    ...(encryptionPassword === undefined
      ? []
      : [{ value: "password", label: "Its encryption password" } as const]),
    { value: "address", label: "Actual's address", hint: serverUrl },
    {
      value: "writes",
      label: writes ? "Make it read-only" : "Let your AI app change it",
      hint: writes ? "now read and write" : "now read-only",
    },
    ...(budgets.length === 1
      ? [{ value: "other", label: "Connect another budget instead" } as const]
      : []),
    BACK,
  ];
}

const CHANGE: Record<
  Value,
  (
    deps: EditDeps,
    budget: PrincipalBudget,
    budgets: Budgets,
  ) => Promise<PrincipalBudget | null>
> = {
  async name({ ask }, budget, budgets) {
    const others = budgets.filter((other) => other !== budget);
    const initial = budget.name ?? undefined;
    return {
      ...budget,
      name: await askName(ask, "Its new name", initial, others),
    };
  },
  key: (deps, budget) => reopened(deps, budget, { apiKey: null }),
  password: (deps, budget) =>
    reopened(deps, budget, { encryptionPassword: null }),
  async address(deps, budget) {
    const serverUrl = await askAddress(deps, budget.serverUrl);
    return reopened(deps, { ...budget, serverUrl }, {});
  },
  async writes({ ask }, budget) {
    if (budget.writes) return { ...budget, writes: false };
    ask.note(
      "Your AI app will be able to add, change and delete transactions, and to change what is budgeted. It can misread what you ask, so check what it is about to do.",
    );
    return (await ask.yes(`Let it change ${labelOf(budget)}?`, false))
      ? { ...budget, writes: true }
      : null;
  },
  async other(deps, budget) {
    deps.ask.note(
      "The new one takes its place here, and the key that setup saved for it is removed. Nothing changes in Actual.",
    );
    if (!(await deps.ask.yes(`Replace ${labelOf(budget)}?`, false)))
      return null;
    // Not offered again: it is there already.
    const { budget: another } = await connectBudget(deps, [budget]);
    return { name: budget.name, ...another };
  },
};

/** The budget once it opens with the change; what didn't change stays put. */
async function reopened(
  deps: EditDeps,
  budget: PrincipalBudget,
  change: { readonly apiKey?: null; readonly encryptionPassword?: null },
): Promise<PrincipalBudget> {
  const { serverUrl, syncId, apiKey, encryptionPassword } = budget;
  // One whose file is gone is asked for, as null.
  const had = {
    apiKey: deps.secret(apiKey, "api key"),
    encryptionPassword:
      encryptionPassword === undefined
        ? undefined
        : deps.secret(encryptionPassword, "encryption password"),
  };
  const opened = await openBudget(deps.ask, deps.checksFor(serverUrl), {
    serverUrl,
    syncId,
    label: labelOf(budget),
    ...had,
    ...change,
  });
  const kept = (
    ref: SecretRef | undefined,
    old: string | null | undefined,
    now: string,
  ): SecretRef => (ref !== undefined && old === now ? ref : { value: now });
  return {
    ...budget,
    apiKey: kept(apiKey, had.apiKey, opened.apiKey),
    ...(opened.encryptionPassword === undefined
      ? {}
      : {
          encryptionPassword: kept(
            encryptionPassword,
            had.encryptionPassword,
            opened.encryptionPassword,
          ),
        }),
  };
}

async function askWhich(
  ask: Questions,
  message: string,
  budgets: Budgets,
): Promise<PrincipalBudget | null> {
  const [only] = budgets;
  if (only !== undefined && budgets.length === 1) return only;
  // By its place in the list: any word could be a Sync ID.
  const place = await ask.choose(message, [
    ...budgets.map((budget, index) => ({
      value: String(index),
      label: labelOf(budget),
      hint: budget.writes ? "read and write" : "read-only",
    })),
    BACK,
  ]);
  return budgets[Number(place)] ?? null;
}

async function askName(
  ask: Questions,
  message: string,
  initial: string | undefined,
  others: Budgets,
): Promise<string> {
  const taken = new Set(
    others.flatMap(({ name }) => (name === null ? [] : [nameKey(name)])),
  );
  const typed = await ask.text({
    message,
    initial,
    problem(answer) {
      const name = budgetName(answer.trim());
      if (name === null) return `It must be ${NAME_RULE}.`;
      return taken.has(nameKey(name))
        ? "Another budget here has that name."
        : undefined;
    },
  });
  return budgetName(typed.trim()) ?? typed;
}
