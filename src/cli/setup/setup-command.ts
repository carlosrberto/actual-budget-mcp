// `setup`: connects a budget to an AI app on this computer, one question at a
// time, and changes what it saved when run again (issue #46). A plain
// function over what it is given, returning the exit code, so a test runs it
// without a terminal.
//
// Nothing is saved before the budget has opened, and nothing that is there is
// replaced or removed without the user's saying so.

import type { Principal } from "../../principals/map.js";
import { type AppDeps, addToApps } from "./add-to-app.js";
import type { Launch } from "./apps.js";
import type { ConnectDeps } from "./connect.js";
import {
  addBudget,
  type Budgets,
  changeBudget,
  type EditDeps,
  labelOf,
  removeBudget,
} from "./edit.js";
import { type Choice, type Questions, Stopped } from "./questions.js";
import { NotSavedError, type Store } from "./store.js";

export interface SetupDeps {
  /** Null when there is no terminal to ask in. */
  readonly ask: Questions | null;
  readonly store: Store;
  /** Whether the apps will need npx, and the Node that runs this has none. */
  readonly lacksNpx: boolean;
  readonly launchFor: (principalId: string) => Launch;
  readonly find: ConnectDeps["find"];
  readonly checksFor: ConnectDeps["checksFor"];
  readonly run: AppDeps["run"];
  readonly err: (text: string) => void;
}

/** A label, as the docs have it: the user never needs another. */
const USER_ID = "user-a";

export const USAGE = `Usage:
  setup    connect your Actual budget to an AI app on this computer,
           or change what you connected before

It asks for all it needs, and takes no arguments: a key typed in a command stays in the shell's history.
`;

const PRIVACY =
  "What your AI app reads of your budget goes to the company behind it.\nMore: https://github.com/carlosrberto/actual-budget-mcp/blob/main/docs/privacy.md";

/** Runs `setup <args>`; resolves with the exit code. */
export async function runSetupCommand(
  args: readonly string[],
  deps: SetupDeps,
): Promise<number> {
  const { ask, store } = deps;
  const refused = (text: string) => {
    deps.err(`${text.trimEnd()}\n`);
    return 1;
  };
  if (args.length > 0) return refused(USAGE);
  if (ask === null) {
    return refused(
      "setup asks questions, so it needs a terminal: run it in one yourself, with nothing piped into it or out of it.",
    );
  }
  if (deps.lacksNpx) {
    return refused(
      "This Node came without npx, which your AI app will use to start the server. Install Node 26 with npm, and run setup again.",
    );
  }
  const stored = store.read();
  const isFirst = stored.kind === "none";
  if (stored.kind === "invalid") {
    return refused(
      `There is a setup already, with a mistake in it: ${store.principalsFile}\n${stored.problem}\nCorrect it, or move that file away to start again, and run setup.`,
    );
  }
  ask.title("actual-budget-mcp");
  try {
    if (isFirst) await setUp(ask, deps);
    else await edit(ask, deps, stored.users);
    return 0;
  } catch (thrown) {
    if (thrown instanceof NotSavedError) {
      ask.problem(thrown.message);
      ask.end("Stopped.");
      return 1;
    }
    if (!(thrown instanceof Stopped)) throw thrown;
    ask.end(whatStays(isFirst, store.read().kind === "none"));
    return 1;
  }
}

function whatStays(isFirst: boolean, isNothingThere: boolean): string {
  if (isNothingThere) return "Stopped. Nothing was saved.";
  return isFirst
    ? "Stopped. Your budget is connected: run setup again to add it to an app."
    : "Stopped. What was saved before stays.";
}

const editDeps = (ask: Questions, deps: SetupDeps): EditDeps => ({
  ask,
  find: deps.find,
  checksFor: deps.checksFor,
  secret: deps.store.secret,
});

async function setUp(ask: Questions, deps: SetupDeps): Promise<void> {
  ask.note(PRIVACY);
  deps.store.save(USER_ID, await addBudget(editDeps(ask, deps), []));
  ask.done(
    `Saved in ${deps.store.principalsFile}\nYour AI app can only read the budget. To change that, run setup again.`,
  );
  await addToApps({ ask, launch: deps.launchFor(USER_ID), run: deps.run });
  ask.end(
    'Done. In a new chat of your app, ask: "What are my account balances in Actual?"',
  );
}

type Action = "add" | "change" | "remove" | "app" | "end";

const actionsFor = (budgets: Budgets): Choice<Action>[] => [
  { value: "add", label: "Add a budget" },
  {
    value: "change",
    label: "Change a budget",
    hint: "its name, key, password, address, or whether it is read-only",
  },
  // The last one goes by connecting another, or by deleting the file.
  ...(budgets.length > 1
    ? [{ value: "remove", label: "Remove a budget" } as const]
    : []),
  { value: "app", label: "Add it to an AI app" },
  { value: "end", label: "Nothing else" },
];

const EDITS = {
  add: addBudget,
  change: changeBudget,
  remove: removeBudget,
};

async function edit(
  ask: Questions,
  deps: SetupDeps,
  users: readonly Principal[],
): Promise<void> {
  const { store } = deps;
  const { id } = await whichUser(ask, users);
  let isChanged = false;
  for (;;) {
    const budgets = budgetsOf(store, id);
    ask.note(`Your budgets:\n${budgets.map(describe).join("\n")}`);
    const action = await ask.choose(
      "What do you want to do?",
      actionsFor(budgets),
    );
    if (action === "end") break;
    if (action === "app") {
      await addToApps({ ask, launch: deps.launchFor(id), run: deps.run });
      continue;
    }
    const after = await EDITS[action](editDeps(ask, deps), budgets);
    if (after === null) {
      ask.note("Nothing was changed.");
      continue;
    }
    store.save(id, after);
    isChanged = true;
    ask.done("Saved");
  }
  ask.end(
    isChanged ? "Done. Restart your AI app to use what you changed." : "Done.",
  );
}

/** Read again after each change: a new secret is then in its file. */
function budgetsOf(store: Store, id: string): Budgets {
  const stored = store.read();
  const user =
    stored.kind === "users"
      ? stored.users.find((other) => other.id === id)
      : undefined;
  if (user === undefined) {
    throw new NotSavedError(
      "Something else changed the file meanwhile. Run setup again.",
    );
  }
  return user.budgets;
}

const describe = (budget: Budgets[number]) =>
  `${labelOf(budget)}, ${budget.writes ? "read and write" : "read-only"}, at ${budget.serverUrl}`;

async function whichUser(
  ask: Questions,
  users: readonly Principal[],
): Promise<Principal> {
  const [only] = users;
  if (only !== undefined && users.length === 1) return only;
  const id = await ask.choose(
    "There are several users here. Which one?",
    users.map((user) => ({ value: user.id, label: user.id })),
  );
  const user = users.find((other) => other.id === id);
  if (user === undefined) throw new Error("not one of the choices");
  return user;
}
