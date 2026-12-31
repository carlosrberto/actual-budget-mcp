// Vitest global setup for the end-to-end project: starts a real Actual
// server, seeds each person's budget, makes one API key per person
// scoped to that person's budget, and hands the test files what they
// need through `provide`. Runs in Vitest's main process, never in a test
// file's process. The package's project (test/package/) does the same
// through `setupWith`, with another server under test and another way to
// start Actual.
//
// The password and keys are made fresh for each run and live only in
// memory: they are never printed or written to disk.

import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { TestProject } from "vitest/node";
import {
  ACTUAL_SERVER_VERSION,
  bootstrap,
  createApiKey,
  login,
  type RunningActual,
  startActualServer,
} from "./harness/actual-server.js";
import { startHoldProxy } from "./harness/hold-proxy.js";
import { seedBudgets } from "./seed/apply.js";
import { USER_A, USER_B } from "./seed/budgets.js";
import type { SeededBudget } from "./seed/model.js";
import {
  USER_K_HOME,
  USER_K_SHOP,
  USER_L_HOME,
  USER_L_SHOP,
  USER_P_HOME,
  USER_P_SHOP,
} from "./seed/several.js";
import { USER_C } from "./seed/user-c.js";
import { USER_D } from "./seed/user-d.js";
import { USER_E } from "./seed/user-e.js";
import { USER_F } from "./seed/user-f.js";
import { USER_G } from "./seed/user-g.js";
import { USER_H } from "./seed/user-h.js";
import { USER_I } from "./seed/user-i.js";
import { USER_J } from "./seed/user-j.js";
import { USER_M, USER_M_TRACKING } from "./seed/user-m.js";
import { USER_N } from "./seed/user-n.js";
import { USER_Q, USER_Q_IDS, USER_Q_POSTING } from "./seed/user-q.js";
import {
  USER_R,
  USER_R_KINDS,
  USER_R_REFILL,
  USER_R_TRACKING,
} from "./seed/user-r.js";
import {
  USER_S,
  USER_S_CONTRACT,
  USER_S_CONTRACT_TRACKING,
  USER_S_GROUPS,
  USER_S_TRACKING,
} from "./seed/user-s.js";
import { USER_T, USER_T_CONTRACT } from "./seed/user-t.js";
import { USER_U, USER_U_CONTRACT } from "./seed/user-u.js";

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
  /** The built server's entry point, to run as a child process over stdio. */
  readonly serverEntry: string;
  readonly serverUrl: string;
  /** Read it with `actualContainer()` (harness/container.ts). */
  readonly containerId: string | undefined;
  /**
   * A session of the server's own, to make and revoke API keys with. The
   * server lives as long as the run.
   */
  readonly session: string;
  readonly userA: SeededPerson;
  readonly userB: SeededPerson;
  /** What each of these budgets is for: test/seed/user-*.ts. */
  readonly userC: SeededPerson;
  readonly userD: SeededPerson;
  readonly userE: SeededPerson;
  /** Those whose budgets the tests change. */
  readonly userF: SeededPerson;
  readonly userG: SeededPerson;
  readonly userH: SeededPerson;
  readonly userI: SeededPerson;
  readonly userJ: SeededPerson;
  /** Two budgets each (test/seed/several.ts): user K's with one key. */
  readonly userK: SeededBudgets;
  readonly userL: SeededBudgets;
  readonly userM: SeededPerson;
  readonly userMTracking: SeededPerson;
  /** Whose statements are compared and added (test/seed/user-n.ts). */
  readonly userN: SeededPerson;
  /** Two budgets with a key each, for the page (test/seed/several.ts). */
  readonly userP: SeededBudgets;
  /** Those whose schedules the tests change, or let Actual post. */
  readonly userQ: SeededPerson;
  readonly userQPosting: SeededPerson;
  readonly userQIds: SeededPerson;
  /** Those with budget automations (test/seed/user-r.ts). */
  readonly userR: SeededPerson;
  readonly userRKinds: SeededPerson;
  readonly userRRefill: SeededPerson;
  readonly userRTracking: SeededPerson;
  /** Those whose categories the tests change (test/seed/user-s.ts). */
  readonly userS: SeededPerson;
  readonly userSGroups: SeededPerson;
  readonly userSTracking: SeededPerson;
  readonly userSContract: SeededPerson;
  readonly userSContractTracking: SeededPerson;
  /** Those whose rules the tests change (test/seed/user-t.ts). */
  readonly userT: SeededPerson;
  readonly userTContract: SeededPerson;
  /** Those whose payees the tests merge (test/seed/user-u.ts). */
  readonly userU: SeededPerson;
  readonly userUContract: SeededPerson;
}

export interface SeededBudgets {
  readonly home: SeededPerson;
  readonly shop: SeededPerson;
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

/**
 * Compiles src/ as `pnpm build` does, into a directory of this run's own
 * (gitignored; removed at the end), so two runs in one checkout don't
 * take each other's server away. The tests then run the server as it ships: compiled JavaScript under plain
 * Node, a child process speaking MCP on its stdio. Inside the repo, so
 * the build finds node_modules and ../package.json as dist/ does.
 */
function buildServer(): ServerUnderTest {
  const root = fileURLToPath(new URL("..", import.meta.url));
  removeStaleBuilds(root);
  const outDir = `${root}${BUILD_PREFIX}${process.pid}/`;
  rmSync(outDir, { recursive: true, force: true });
  execFileSync(
    fileURLToPath(new URL("../node_modules/.bin/tsc", import.meta.url)),
    ["-p", "tsconfig.build.json", "--outDir", outDir],
    { cwd: root, stdio: ["ignore", "inherit", "inherit"] },
  );
  return {
    entry: `${outDir}index.js`,
    remove: () => rmSync(outDir, { recursive: true, force: true }),
  };
}

const BUILD_PREFIX = ".e2e-dist-";

/** Removes the builds of runs that were killed before they could. */
function removeStaleBuilds(root: string): void {
  for (const name of readdirSync(root)) {
    if (!name.startsWith(BUILD_PREFIX)) continue;
    const pid = Number(name.slice(BUILD_PREFIX.length));
    if (Number.isInteger(pid) && pid > 0 && !isRunning(pid)) {
      rmSync(`${root}${name}`, { recursive: true, force: true });
    }
  }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (thrown) {
    // EPERM: there, but someone else's.
    return (thrown as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * A new client address for each request, from the documentation ranges
 * (RFC 5737): three times 254 of them. Actual allows 500 requests a
 * minute from one address (sync-server 26.12.0, `app.use(rateLimit(`),
 * and the whole suite makes about that many; past it, a test fails with
 * `rate-limited`, or waits for a request that never comes. Actual takes
 * the address from `X-Forwarded-For` when a private address sends it
 * (`trustedProxies`), so the server under test stays as it ships.
 */
function addresses(): () => string {
  const networks = ["192.0.2", "198.51.100", "203.0.113"];
  let count = 0;
  return () => {
    count += 1;
    return `${networks[count % 3]}.${1 + (count % 254)}`;
  };
}

/** The server the tests run, and how to remove what was made for it. */
export interface ServerUnderTest {
  readonly entry: string;
  remove(): void;
}

export interface SetupParts {
  makeServer(): ServerUnderTest;
  startActual(): Promise<RunningActual>;
}

export default function setup(
  project: TestProject,
): Promise<() => Promise<void>> {
  return setupWith(project, {
    makeServer: buildServer,
    startActual: startActualServer,
  });
}

export async function setupWith(
  project: TestProject,
  { makeServer, startActual }: SetupParts,
): Promise<() => Promise<void>> {
  checkPairing();
  const underTest = makeServer();
  // Run Actual's library as a deployment does: under NODE_ENV=test it
  // takes other paths (no metadata writes, syncing left off after a
  // load, no upload check). The e2e project's `env` does the same for
  // the test files.
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  const server = await startActual().catch((thrown) => {
    underTest.remove();
    throw thrown;
  });
  let forwarder: Awaited<ReturnType<typeof startHoldProxy>> | undefined;
  try {
    const password = randomBytes(24).toString("base64url");
    const userBEncryption = randomBytes(24).toString("base64url");
    const userGEncryption = randomBytes(24).toString("base64url");
    const userKEncryption = randomBytes(24).toString("base64url");
    await bootstrap(server.url, password);
    const [
      userA,
      userB,
      userC,
      userD,
      userE,
      userF,
      userG,
      userH,
      userI,
      userJ,
      homeOfK,
      shopOfK,
      homeOfL,
      shopOfL,
      userM,
      userMTracking,
      userN,
      homeOfP,
      shopOfP,
      userQ,
      userQPosting,
      userQIds,
      userR,
      userRKinds,
      userRRefill,
      userRTracking,
      userS,
      userSGroups,
      userSTracking,
      userSContract,
      userSContractTracking,
      userT,
      userTContract,
      userU,
      userUContract,
    ] = await seedBudgets(
      server.url,
      password,
      [
        USER_A,
        USER_B,
        USER_C,
        USER_D,
        USER_E,
        USER_F,
        USER_G,
        USER_H,
        USER_I,
        USER_J,
        USER_K_HOME,
        USER_K_SHOP,
        USER_L_HOME,
        USER_L_SHOP,
        USER_M,
        USER_M_TRACKING,
        USER_N,
        USER_P_HOME,
        USER_P_SHOP,
        USER_Q,
        USER_Q_POSTING,
        USER_Q_IDS,
        USER_R,
        USER_R_KINDS,
        USER_R_REFILL,
        USER_R_TRACKING,
        USER_S,
        USER_S_GROUPS,
        USER_S_TRACKING,
        USER_S_CONTRACT,
        USER_S_CONTRACT_TRACKING,
        USER_T,
        USER_T_CONTRACT,
        USER_U,
        USER_U_CONTRACT,
      ],
      {
        [USER_B.name]: userBEncryption,
        [USER_G.name]: userGEncryption,
        [USER_K_SHOP.name]: userKEncryption,
      },
    );
    if (
      !userA ||
      !userB ||
      !userC ||
      !userD ||
      !userE ||
      !userF ||
      !userG ||
      !userH ||
      !userI ||
      !userJ ||
      !homeOfK ||
      !shopOfK ||
      !homeOfL ||
      !shopOfL ||
      !userM ||
      !userMTracking ||
      !userN ||
      !homeOfP ||
      !shopOfP ||
      !userQ ||
      !userQPosting ||
      !userQIds ||
      !userR ||
      !userRKinds ||
      !userRRefill ||
      !userRTracking ||
      !userS ||
      !userSGroups ||
      !userSTracking ||
      !userSContract ||
      !userSContractTracking ||
      !userT ||
      !userTContract ||
      !userU ||
      !userUContract
    ) {
      throw new Error("The seed did not return every budget");
    }
    const token = await login(server.url, password);
    const keyFor = (name: string, ...seeded: SeededBudget[]) =>
      createApiKey(
        server.url,
        token,
        name,
        seeded.map(({ cloudFileId }) => cloudFileId),
      );
    const person = async (
      name: string,
      seeded: SeededBudget,
      key = keyFor(name, seeded),
    ) => ({
      syncId: seeded.syncId,
      cloudFileId: seeded.cloudFileId,
      accountIds: seeded.accountIds,
      categoryIds: seeded.categoryIds,
      payeeIds: seeded.payeeIds,
      apiKey: await key,
    });
    const keyOfK = keyFor("user-k", homeOfK, shopOfK);
    forwarder = await startHoldProxy(server.url, {
      clientAddress: addresses(),
    });
    project.provide("e2e", {
      serverEntry: underTest.entry,
      serverUrl: forwarder.url,
      containerId: server.containerId,
      session: token,
      userA: await person("user-a", userA),
      userB: {
        ...(await person("user-b", userB)),
        encryptionPassword: userBEncryption,
      },
      userC: await person("user-c", userC),
      userD: await person("user-d", userD),
      userE: await person("user-e", userE),
      userF: await person("user-f", userF),
      userG: {
        ...(await person("user-g", userG)),
        encryptionPassword: userGEncryption,
      },
      userH: await person("user-h", userH),
      userI: await person("user-i", userI),
      userJ: await person("user-j", userJ),
      userK: {
        home: await person("user-k", homeOfK, keyOfK),
        shop: {
          ...(await person("user-k", shopOfK, keyOfK)),
          encryptionPassword: userKEncryption,
        },
      },
      userL: {
        home: await person("user-l-home", homeOfL),
        shop: await person("user-l-shop", shopOfL),
      },
      userM: await person("user-m", userM),
      userMTracking: await person("user-m-tracking", userMTracking),
      userN: await person("user-n", userN),
      userP: {
        home: await person("user-p-home", homeOfP),
        shop: await person("user-p-shop", shopOfP),
      },
      userQ: await person("user-q", userQ),
      userQPosting: await person("user-q-posting", userQPosting),
      userQIds: await person("user-q-ids", userQIds),
      userR: await person("user-r", userR),
      userRKinds: await person("user-r-kinds", userRKinds),
      userRRefill: await person("user-r-refill", userRRefill),
      userRTracking: await person("user-r-tracking", userRTracking),
      userS: await person("user-s", userS),
      userSGroups: await person("user-s-groups", userSGroups),
      userSTracking: await person("user-s-tracking", userSTracking),
      userSContract: await person("user-s-contract", userSContract),
      userSContractTracking: await person(
        "user-s-contract-tracking",
        userSContractTracking,
      ),
      userT: await person("user-t", userT),
      userTContract: await person("user-t-contract", userTContract),
      userU: await person("user-u", userU),
      userUContract: await person("user-u-contract", userUContract),
    });
  } catch (error) {
    await forwarder?.close();
    await server.stop();
    underTest.remove();
    throw error;
  }
  return async () => {
    await forwarder?.close();
    await server.stop();
    underTest.remove();
    process.env.NODE_ENV = previousNodeEnv;
  };
}
