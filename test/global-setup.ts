// Vitest global setup for the end-to-end project: starts a real Actual
// server, seeds two people's budgets, makes one API key per person
// scoped to that person's budget, and hands the test files what they
// need through `provide`. Runs in Vitest's main process, never in a test
// file's process.
//
// The password and keys are made fresh for each run and live only in
// memory: they are never printed or written to disk.

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { TestProject } from "vitest/node";
import {
  ACTUAL_SERVER_VERSION,
  bootstrap,
  createApiKey,
  login,
  startActualServer,
} from "./harness/actual-server.js";
import { seedBudgets } from "./seed/apply.js";
import { ANA, BEN } from "./seed/budgets.js";
import type { SeededBudget } from "./seed/model.js";

export interface SeededPerson {
  readonly syncId: string;
  readonly cloudFileId: string;
  readonly apiKey: string;
  readonly accountIds: Readonly<Record<string, string>>;
  readonly categoryIds: Readonly<Record<string, string>>;
  readonly payeeIds: Readonly<Record<string, string>>;
  /** Only for an encrypted budget; made fresh for the run. */
  readonly encryptionPassword?: string;
}

export interface E2eContext {
  readonly serverUrl: string;
  readonly containerId: string;
  readonly ana: SeededPerson;
  readonly ben: SeededPerson;
}

declare module "vitest" {
  export interface ProvidedContext {
    e2e: E2eContext;
  }
}

/**
 * Refuses to run unless package.json pins @actual-app/api to exactly
 * the server image's version. (The package's exports don't include its
 * package.json, so the pin is read from ours; the frozen lockfile makes
 * the installed version the pinned one.)
 */
function checkPairing(): void {
  const manifest = JSON.parse(
    readFileSync(new URL("../package.json", import.meta.url), "utf8"),
  ) as { dependencies?: Record<string, string> };
  const pinned = manifest.dependencies?.["@actual-app/api"];
  if (pinned !== ACTUAL_SERVER_VERSION) {
    throw new Error(
      `package.json pins @actual-app/api ${String(pinned)} but the harness pins actual-server ${ACTUAL_SERVER_VERSION}; move them together`,
    );
  }
}

export default async function setup(
  project: TestProject,
): Promise<() => Promise<void>> {
  checkPairing();
  // Run Actual's library as a deployment does: under NODE_ENV=test it
  // takes other paths (no metadata writes, syncing left off after a
  // load, no upload check). The e2e project's `env` does the same for
  // the test files.
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  const server = await startActualServer();
  try {
    const password = randomBytes(24).toString("base64url");
    const benEncryption = randomBytes(24).toString("base64url");
    await bootstrap(server.url, password);
    const [ana, ben] = await seedBudgets(server.url, password, [ANA, BEN], {
      [BEN.name]: benEncryption,
    });
    if (!ana || !ben) throw new Error("The seed did not return both budgets");
    const token = await login(server.url, password);
    const person = async (name: string, seeded: SeededBudget) => ({
      syncId: seeded.syncId,
      cloudFileId: seeded.cloudFileId,
      accountIds: seeded.accountIds,
      categoryIds: seeded.categoryIds,
      payeeIds: seeded.payeeIds,
      apiKey: await createApiKey(server.url, token, name, [seeded.cloudFileId]),
    });
    project.provide("e2e", {
      serverUrl: server.url,
      containerId: server.containerId,
      ana: await person("ana", ana),
      ben: { ...(await person("ben", ben)), encryptionPassword: benEncryption },
    });
  } catch (error) {
    await server.stop();
    throw error;
  }
  return async () => {
    await server.stop();
    process.env.NODE_ENV = previousNodeEnv;
  };
}
