// The principals file as `setup` edits it: one user's budgets are replaced
// in the text, and every other user, and what else the user's entry says,
// stays as it was. What it makes is read back before it is given.

import { isAbsolute, relative } from "node:path";
import {
  type Principal,
  type PrincipalBudget,
  principalsFromFile,
  type SecretRef,
} from "../../principals/map.js";

/** What setup writes again; the rest of an entry is kept. */
const BUDGET_FIELDS = new Set([
  "budgets",
  "serverUrl",
  "syncId",
  "apiKeyFile",
  "encryptionPasswordFile",
  "writes",
]);

/**
 * The users of a principals file; throws a PrincipalMapError when the server
 * wouldn't take it. A secret's file may be missing: setup can put another.
 */
export function usersOf(text: string, baseDir: string): readonly Principal[] {
  return principalsFromFile(text, { baseDir, isFile: () => true }).principals;
}

/** The files a list of users' secrets are in. */
export function secretFiles(users: readonly Principal[]): ReadonlySet<string> {
  return new Set(
    users
      .flatMap(({ budgets }) => budgets)
      .flatMap(({ apiKey, encryptionPassword }) => [apiKey, encryptionPassword])
      .flatMap((ref) => (ref !== undefined && "file" in ref ? [ref.file] : [])),
  );
}

/** The text with that user's budgets replaced; the user is added if new. */
export function withBudgets(
  text: string | null,
  id: string,
  budgets: readonly PrincipalBudget[],
  baseDir: string,
): string {
  const entries: Record<string, unknown>[] =
    text === null ? [] : JSON.parse(text).principals;
  const old = entries.find((entry) => entry.id === id);
  const kept = Object.entries(old ?? { id }).filter(
    ([field]) => !BUDGET_FIELDS.has(field),
  );
  const entry = {
    ...Object.fromEntries(kept),
    ...budgetFields(budgets, baseDir),
  };
  const principals =
    old === undefined
      ? [...entries, entry]
      : entries.map((other) => (other === old ? entry : other));
  const made = `${JSON.stringify({ principals }, null, 2)}\n`;
  usersOf(made, baseDir);
  return made;
}

/** One budget without a name is the entry itself; others are a list. */
function budgetFields(budgets: readonly PrincipalBudget[], baseDir: string) {
  const [only] = budgets;
  if (only !== undefined && budgets.length === 1 && only.name === null) {
    return fieldsOf(only, baseDir);
  }
  return {
    budgets: budgets.map((budget) => ({
      name: budget.name,
      ...fieldsOf(budget, baseDir),
    })),
  };
}

function fieldsOf(budget: PrincipalBudget, baseDir: string) {
  const { serverUrl, syncId, apiKey, encryptionPassword, writes } = budget;
  return {
    serverUrl,
    syncId,
    apiKeyFile: pathOf(apiKey, baseDir),
    ...(encryptionPassword === undefined
      ? {}
      : { encryptionPasswordFile: pathOf(encryptionPassword, baseDir) }),
    ...(writes ? { writes } : {}),
  };
}

/** From the file's own folder when it is in it, so the folder can move. */
function pathOf(ref: SecretRef, baseDir: string): string {
  // The file has no field for a secret itself.
  if (!("file" in ref)) throw new Error("a secret that isn't in a file");
  const path = relative(baseDir, ref.file);
  return path.startsWith("..") || isAbsolute(path) ? ref.file : path;
}
