// Isolation between people, with real worker processes against the real
// Actual (decision 0007): Ana and Ben in one principal map, read through
// the pool, a worker source each, and the unchanged tools over
// BudgetAccess. This file's process plays the main process; the workers
// are the compiled src/worker.ts, as a deployment forks them.
//
// - each person sees only their own budget, also when both read at once;
// - a principal that matches no one, or two, is refused with no worker
//   started;
// - killing one person's worker mid-read fails that read only, its copy
//   is swept before the failure is heard, the other person's read goes
//   on, and the next read starts a new worker;
// - a hung read is killed and swept;
// - every read has its own worker, gone with its copy once the read is
//   answered, and two reads for one person, from two accesses, take
//   turns (decision 0010);
// - no secret is in a worker's start message, its environment, or the
//   log, and a worker gets only its own person's files.

import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { COPY_PREFIX, sweepStaleCopies } from "../../src/actual/copies.js";
import { dayOf } from "../../src/actual/days.js";
import type { LogEntry } from "../../src/log/index.js";
import { withPrincipal } from "../../src/log/index.js";
import { forkWorker, type WorkerHandle } from "../../src/principals/fork.js";
import {
  type Principal,
  type PrincipalMap,
  principalsFromFile,
} from "../../src/principals/map.js";
import {
  createPrincipalPool,
  type PrincipalPool,
} from "../../src/principals/pool.js";
import type { ToWorker } from "../../src/principals/protocol.js";
import { createWorkerSource } from "../../src/principals/worker-source.js";
import { budgetAccess, TOOLS } from "../../src/tools/index.js";
import {
  DOWNLOAD_PATH,
  type HoldProxy,
  startHoldProxy,
} from "../harness/hold-proxy.js";
import { context, heldDuring } from "./helpers.js";

const { ana, ben } = context();
const SECRETS = [ana.apiKey, ben.apiKey, ben.encryptionPassword ?? ""];
const WORKER_ENTRY = join(dirname(context().serverEntry), "worker.js");
const listAccounts = TOOLS.find((tool) => tool.name === "list_accounts");

let proxy: HoldProxy;
let secretsDir: string;

beforeAll(async () => {
  proxy = await startHoldProxy(context().serverUrl);
  secretsDir = await mkdtemp(join(tmpdir(), "e2e-secrets-"));
  const write = (name: string, text: string) =>
    writeFile(join(secretsDir, name), text, { mode: 0o600 });
  await write("ana-key", `${ana.apiKey}\n`);
  await write("ben-key", `${ben.apiKey}\n`);
  await write("ben-password", `${ben.encryptionPassword ?? ""}\n`);
});

afterAll(async () => {
  await proxy.close();
});

/** The two people's map, as the principals file gives it. */
function twoPeople(extra: unknown[] = []): PrincipalMap {
  const entry = (id: string, person: typeof ana, password?: string) => ({
    id,
    serverUrl: proxy.url,
    syncId: person.syncId,
    apiKeyFile: `${id}-key`,
    ...(password === undefined ? {} : { encryptionPasswordFile: password }),
  });
  return principalsFromFile(
    JSON.stringify({
      principals: [
        entry("ana", ana),
        entry("ben", ben, "ben-password"),
        ...extra,
      ],
    }),
    { baseDir: secretsDir, isFile: () => true },
  );
}

interface Started {
  readonly principal: string;
  readonly handle: WorkerHandle;
  readonly sent: ToWorker[];
}

interface Fixture {
  readonly pool: PrincipalPool;
  readonly started: Started[];
  readonly logged: LogEntry[];
  readonly tempRoot: string;
}

const fixtures: Fixture[] = [];

afterEach(async () => {
  for (const fixture of fixtures.splice(0)) await fixture.pool.stop();
  proxy.release();
});

/** A pool over real workers, recording each start and what it was sent. */
async function poolOf(
  map: PrincipalMap,
  options: { requestTimeoutMs?: number } = {},
): Promise<Fixture> {
  const tempRoot = await mkdtemp(join(tmpdir(), "e2e-workers-"));
  const started: Started[] = [];
  const logged: LogEntry[] = [];
  const log = { write: (entry: LogEntry) => logged.push(entry) };
  const pool = createPrincipalPool(map, (principal: Principal) =>
    createWorkerSource({
      spawn: () => {
        const handle = forkWorker(WORKER_ENTRY, {
          PATH: process.env.PATH,
          NODE_ENV: "production",
          // As a client may pass its environment on: never reaches a worker.
          ACTUAL_API_KEY: ana.apiKey,
        });
        const sent: ToWorker[] = [];
        started.push({ principal: principal.id, handle, sent });
        return {
          ...handle,
          pid: handle.pid,
          send: (message) => {
            sent.push(message);
            return handle.send(message);
          },
        };
      },
      spec: {
        serverUrl: principal.serverUrl,
        syncId: principal.syncId,
        apiKey: principal.apiKey,
        ...(principal.encryptionPassword === undefined
          ? {}
          : { encryptionPassword: principal.encryptionPassword }),
        tempRoot,
      },
      requestTimeoutMs: options.requestTimeoutMs ?? 30_000,
      sweep: () => sweepStaleCopies(tempRoot),
      log: withPrincipal(log, principal.id),
    }),
  );
  const fixture = { pool, started, logged, tempRoot };
  fixtures.push(fixture);
  return fixture;
}

interface Answer {
  accounts: { id: string; name: string }[];
}

/** list_accounts for a principal, through the pool and BudgetAccess. */
async function accountsOf(pool: PrincipalPool, id: string): Promise<Answer> {
  const answer = pool.sourceFor(id);
  if (!answer.ok) throw new Error(`refused: ${answer.reason}`);
  if (listAccounts === undefined) throw new Error("no list_accounts");
  const budget = budgetAccess(answer.source);
  return (await listAccounts.run(listAccounts.input.parse({}), {
    budget,
    today: () => dayOf(new Date()),
  })) as Answer;
}

function idsOf(answer: Answer): string[] {
  return answer.accounts.map((account) => account.id).sort();
}

const openIds = (person: typeof ana, closed: readonly string[]) =>
  Object.entries(person.accountIds)
    .filter(([key]) => !closed.includes(key))
    .map(([, id]) => id)
    .sort();

async function copiesIn(dir: string): Promise<string[]> {
  return (await readdir(dir)).filter((name) => name.startsWith(COPY_PREFIX));
}

/** A worker's pid; a worker without one fails the test, before any kill. */
function pidOf(handle: WorkerHandle | undefined): number {
  const pid = handle?.pid;
  if (pid === undefined) throw new Error("the worker has no pid");
  return pid;
}

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe("each person sees only their own budget", () => {
  it("one after the other, and both at once, each in their own worker", async () => {
    const { pool, started } = await poolOf(twoPeople());
    const anaIds = idsOf(await accountsOf(pool, "ana"));
    const benIds = idsOf(await accountsOf(pool, "ben"));
    // Ana's closed wallet is left out by default.
    expect(anaIds).toEqual(openIds(ana, ["wallet"]));
    expect(benIds).toEqual(openIds(ben, []));
    for (const id of anaIds) expect(benIds).not.toContain(id);

    const [anaAgain, benAgain] = await Promise.all([
      accountsOf(pool, "ana"),
      accountsOf(pool, "ben"),
    ]);
    expect(idsOf(anaAgain)).toEqual(anaIds);
    expect(idsOf(benAgain)).toEqual(benIds);
    // A worker per read, each the person's own.
    expect(started.map((s) => s.principal).sort()).toEqual([
      "ana",
      "ana",
      "ben",
      "ben",
    ]);
    expect(new Set(started.map((s) => pidOf(s.handle))).size).toBe(4);
  });
});

describe("a principal that matches no one, or two", () => {
  it.each([
    ["no one", twoPeople, "cleo", "unknown"],
    [
      "two",
      // A map with a twin, built without the file's own duplicate check.
      () => {
        const map = twoPeople();
        const [first] = map.principals;
        if (first === undefined) throw new Error("no principal");
        return {
          principals: [...map.principals, { ...first, syncId: ben.syncId }],
        };
      },
      "ana",
      "ambiguous",
    ],
  ] as const)(
    "matching %s is refused before any worker starts",
    async (_, map, id, reason) => {
      const { pool, started, tempRoot } = await poolOf(map());
      expect(pool.sourceFor(id)).toEqual({ ok: false, reason });
      expect(started).toEqual([]);
      expect(await readdir(tempRoot)).toEqual([]);
    },
  );

  it("two in the principals file refuse the whole map", () => {
    expect(() =>
      twoPeople([
        {
          id: "ana",
          serverUrl: proxy.url,
          syncId: ben.syncId,
          apiKeyFile: "ben-key",
        },
      ]),
    ).toThrow(/Two principals have the id "ana"/);
  });
});

describe("one person's worker killed in the middle of a read", () => {
  it("fails that read only, is swept first, and the next read starts a new worker", async () => {
    const { pool, started, logged, tempRoot } = await poolOf(twoPeople());
    // Ana's read held at the download; Ben reads meanwhile.
    const { held } = proxy.holdNext(DOWNLOAD_PATH);
    const anaRead = accountsOf(pool, "ana");
    anaRead.catch(() => undefined);
    await heldDuring(held, anaRead);
    expect(idsOf(await accountsOf(pool, "ben"))).toEqual(openIds(ben, []));
    const anaWorker = pidOf(started.find((s) => s.principal === "ana")?.handle);
    expect(await copiesIn(tempRoot)).toHaveLength(1);

    process.kill(anaWorker, "SIGKILL");
    await expect(anaRead).rejects.toMatchObject({ code: "worker-failed" });
    // Swept before the read was failed.
    expect(await copiesIn(tempRoot)).toEqual([]);
    expect(logged).toContainEqual(
      expect.objectContaining({ event: "sweep", principal: "ana", count: 1 }),
    );
    proxy.release();

    // Ben reads on; Ana's next read starts a new worker.
    expect(idsOf(await accountsOf(pool, "ben"))).toEqual(openIds(ben, []));
    expect(idsOf(await accountsOf(pool, "ana"))).toEqual(
      openIds(ana, ["wallet"]),
    );
    const anaWorkers = started.filter((s) => s.principal === "ana");
    expect(anaWorkers).toHaveLength(2);
    expect(pidOf(anaWorkers[1]?.handle)).not.toBe(anaWorker);
  });
});

describe("a worker that hangs", () => {
  it("is killed at the read timeout, its copy swept, and replaced on the next read", async () => {
    // Long enough for the next read, a fresh worker and a download, to
    // fit in it under the whole suite's load.
    const { pool, started, logged, tempRoot } = await poolOf(twoPeople(), {
      requestTimeoutMs: 5000,
    });
    const { held } = proxy.holdNext(DOWNLOAD_PATH);
    const anaRead = accountsOf(pool, "ana");
    anaRead.catch(() => undefined);
    await heldDuring(held, anaRead);
    expect(await copiesIn(tempRoot)).toHaveLength(1);
    await expect(anaRead).rejects.toMatchObject({ code: "timeout" });
    expect(running(pidOf(started[0]?.handle))).toBe(false);
    expect(await copiesIn(tempRoot)).toEqual([]);
    expect(logged).toContainEqual(
      expect.objectContaining({
        event: "worker",
        principal: "ana",
        code: "timeout",
      }),
    );
    proxy.release();
    expect(idsOf(await accountsOf(pool, "ana"))).toEqual(
      openIds(ana, ["wallet"]),
    );
    expect(started).toHaveLength(2);
  });
});

describe("a worker per read", () => {
  it("is gone, with its copy, once the read is answered", async () => {
    const { pool, started, logged, tempRoot } = await poolOf(twoPeople());
    await accountsOf(pool, "ana");
    expect(running(pidOf(started[0]?.handle))).toBe(false);
    expect(await copiesIn(tempRoot)).toEqual([]);
    // An ordinary end: no failure, no sweep, no library text.
    expect(logged.filter((entry) => entry.code !== undefined)).toEqual([]);
    expect(logged.filter((entry) => entry.event === "sweep")).toEqual([]);
  });

  it("is gone, with its copy, when the open fails: it held the person's key", async () => {
    // Ana's key, for Ben's budget: Actual refuses it.
    const { pool, started, tempRoot } = await poolOf(
      twoPeople([
        {
          id: "cleo",
          serverUrl: proxy.url,
          syncId: ben.syncId,
          apiKeyFile: "ana-key",
        },
      ]),
    );
    await expect(accountsOf(pool, "cleo")).rejects.toMatchObject({
      code: "budget-not-found",
    });
    expect(running(pidOf(started[0]?.handle))).toBe(false);
    expect(await copiesIn(tempRoot)).toEqual([]);
  });

  it("serves two overlapping reads for one person in turn, one worker at a time", async () => {
    const { pool, started } = await poolOf(twoPeople());
    const { held } = proxy.holdNext(DOWNLOAD_PATH);
    // Two reads, two accesses over the person's one source.
    const first = accountsOf(pool, "ana");
    const second = accountsOf(pool, "ana");
    await heldDuring(held, first);
    await sleep(300);
    // The second waits its turn: no second worker while the first reads.
    expect(started).toHaveLength(1);
    proxy.release();
    const [one, two] = await Promise.all([first, second]);
    expect(idsOf(one)).toEqual(openIds(ana, ["wallet"]));
    expect(idsOf(two)).toEqual(idsOf(one));
    expect(started).toHaveLength(2);
    expect(running(pidOf(started[0]?.handle))).toBe(false);
    expect(running(pidOf(started[1]?.handle))).toBe(false);
  });
});

describe("credentials", () => {
  it("never cross: a worker is sent only its own person's files, and no secret anywhere", async () => {
    const { pool, started, logged } = await poolOf(twoPeople());
    await accountsOf(pool, "ana");
    await accountsOf(pool, "ben");
    const initOf = (id: string) =>
      started
        .find((s) => s.principal === id)
        ?.sent.find((m) => m.type === "init");
    expect(initOf("ana")).toEqual({
      type: "init",
      spec: {
        serverUrl: proxy.url,
        syncId: ana.syncId,
        apiKey: { file: join(secretsDir, "ana-key") },
        tempRoot: expect.any(String),
      },
    });
    expect(initOf("ben")).toMatchObject({
      spec: {
        syncId: ben.syncId,
        apiKey: { file: join(secretsDir, "ben-key") },
        encryptionPassword: { file: join(secretsDir, "ben-password") },
      },
    });
    const everything =
      JSON.stringify(started.map((s) => s.sent)) + JSON.stringify(logged);
    SECRETS.forEach((secret, index) => {
      expect(everything.includes(secret), `secret #${index} crossed`).toBe(
        false,
      );
    });
  });

  // Read back from the process itself, where the OS lets us: Linux's
  // /proc. On macOS the environment can't be read from outside, and
  // fork.test.ts checks the filter that builds it.
  it.skipIf(process.platform !== "linux")(
    "a worker's environment has no ACTUAL_ variable",
    async () => {
      const { pool, started } = await poolOf(twoPeople());
      // Held at the download, so the worker is still there to read.
      const { held } = proxy.holdNext(DOWNLOAD_PATH);
      const read = accountsOf(pool, "ana");
      await heldDuring(held, read);
      const { readFile } = await import("node:fs/promises");
      const environ = await readFile(
        `/proc/${pidOf(started[0]?.handle)}/environ`,
        "utf8",
      );
      proxy.release();
      await read;
      expect(
        environ.split("\0").some((line) => line.startsWith("ACTUAL_")),
      ).toBe(false);
      expect(environ.includes(ana.apiKey)).toBe(false);
    },
  );
});
