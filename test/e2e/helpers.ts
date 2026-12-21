// Helpers shared by the end-to-end test files.

import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as api from "@actual-app/api";
import { expect, inject } from "vitest";
import type { Account, ActualConnection } from "../../src/actual/index.js";
import type { SeededPerson } from "../global-setup.js";

export function context() {
  return inject("e2e");
}

/** A person's connection: their key, their budget, its encryption password. */
export function connectionFor(
  person: SeededPerson,
  change: Partial<ActualConnection> = {},
): ActualConnection {
  return {
    serverUrl: context().serverUrl,
    credential: { kind: "api-key", key: person.apiKey },
    syncId: person.syncId,
    ...(person.encryptionPassword === undefined
      ? {}
      : { encryptionPassword: person.encryptionPassword }),
    ...change,
  };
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

/**
 * Asserts that a refusal says nothing of any secret, anywhere in it.
 * The assertion is on a boolean, so a failure doesn't print the secret.
 */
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
  secrets.forEach((secret, index) => {
    expect(text.includes(secret), `the error contains secret #${index}`).toBe(
      false,
    );
  });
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

/**
 * Resolves once the held request has arrived. If the read it belongs to
 * ends first, it never will: fails at once with what the read gave.
 */
export async function heldDuring(
  held: Promise<void>,
  read: Promise<unknown>,
): Promise<void> {
  const ended = read.then((answer) => {
    throw new Error(
      `The read ended before its held request: ${JSON.stringify(answer).slice(0, 500)}`,
    );
  });
  await Promise.race([held, ended]);
}

/** A fresh directory for the adapter's temporary copies, to watch it. */
export function tempRoot(): Promise<string> {
  return mkdtemp(join(tmpdir(), "e2e-root-"));
}

export async function entries(dir: string): Promise<string[]> {
  return readdir(dir);
}

/**
 * Whether Actual's library, in this process, still holds a user token.
 * Read through the library's own `subscribe-get-user`, which answers
 * null when it has none.
 */
export async function libraryHoldsToken(): Promise<boolean> {
  const internal = api.internal;
  if (internal === null) return false;
  return (await internal.send("subscribe-get-user")) !== null;
}
