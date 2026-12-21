// Helpers shared by the end-to-end test files.

import { expect, inject } from "vitest";
import type {
  Account,
  ActualConnection,
  ActualCredential,
} from "../../src/actual/index.js";
import type { SeededPerson } from "../global-setup.js";

export function context() {
  return inject("e2e");
}

export function connectionFor(
  person: SeededPerson,
  credential: ActualCredential = { kind: "api-key", key: person.apiKey },
): ActualConnection {
  return { serverUrl: context().serverUrl, credential, syncId: person.syncId };
}

/** Accounts without ids, by name, to compare with the hand-written answers. */
export function byName(accounts: readonly Account[]) {
  return accounts
    .map(({ name, offBudget, closed, balance }) => ({
      name,
      offBudget,
      closed,
      balance,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Asserts that a refusal says nothing of any secret, anywhere in it. */
export function expectNoSecret(
  thrown: unknown,
  secrets: readonly string[],
): void {
  const error = thrown as Error;
  const text = [
    error.message,
    error.stack ?? "",
    JSON.stringify(error),
    JSON.stringify(
      Object.getOwnPropertyNames(error).map((name) =>
        String(Reflect.get(error, name)),
      ),
    ),
    String(error.cause ?? ""),
  ].join("\n");
  for (const secret of secrets) expect(text).not.toContain(secret);
}

/** Runs `run`, expecting it to throw; returns what it threw. */
export async function refusal(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (thrown) {
    return thrown;
  }
  throw new Error("expected a refusal, but the call succeeded");
}
