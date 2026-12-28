// Two people with two budgets each, over HTTP and stdio, against the real
// Actual (decision 0036). Both call theirs by the same two names, so that a
// mix-up of people would find a budget, the wrong one. User K has one key
// for both, and one budget is encrypted and only read; user L has a key
// each, and changes both. These budgets are this file's alone.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import { budgetId } from "../../src/principals/budget-names.js";
import type { SeededPerson } from "../global-setup.js";
import { readStoredBudget } from "../harness/actual-server.js";
import { actualContainer } from "../harness/container.js";
import {
  DOWNLOAD_PATH,
  type HoldProxy,
  SYNC_PATH,
  startHoldProxy,
} from "../harness/hold-proxy.js";
import { context, heldDuring } from "./helpers.js";
import {
  connect,
  type Deployment,
  deploymentOf,
  type HttpServer,
  startHttp,
} from "./http.js";
import { leakedSecrets, logLines, runToExit, startServer } from "./mcp.js";

const { userK, userL, serverUrl } = context();
const HOME = "Our Household";
const SHOP = "Side Business";
const KEYS_USED = "several-key";

let proxy: HoldProxy;
let place: Deployment;
let server: HttpServer;
let k: Client;
let l: Client;

const entries = (url: string) => [
  {
    id: "user-k",
    serverUrl: url,
    apiKeyFile: "k-key",
    budgets: [
      { name: HOME, syncId: userK.home.syncId, writes: true },
      {
        name: SHOP,
        syncId: userK.shop.syncId,
        encryptionPasswordFile: "k-shop-password",
      },
    ],
  },
  {
    id: "user-l",
    serverUrl: url,
    budgets: [
      {
        name: HOME,
        syncId: userL.home.syncId,
        apiKeyFile: "l-home-key",
        writes: true,
      },
      {
        name: SHOP,
        syncId: userL.shop.syncId,
        apiKeyFile: "l-shop-key",
        writes: true,
      },
    ],
  },
];

beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
  place = await deploymentOf(entries(proxy.url), {
    "k-key": userK.home.apiKey,
    "k-shop-password": userK.shop.encryptionPassword ?? "",
    "l-home-key": userL.home.apiKey,
    "l-shop-key": userL.shop.apiKey,
  });
  const tokens = [
    await place.tokenFor("user-k"),
    await place.tokenFor("user-l"),
  ];
  server = await startHttp(place.env);
  k = await connect(server.url, tokens[0] ?? "");
  l = await connect(server.url, tokens[1] ?? "");
});

afterAll(async () => {
  await k?.close();
  await l?.close();
  await server?.stop();
  await proxy?.close();
});

type Args = Record<string, unknown>;

async function answer<T>(client: Client, name: string, args: Args) {
  const result = await client.callTool({ name, arguments: args });
  if (result.isError) throw new Error(JSON.stringify(result.content));
  return result.structuredContent as T & { budget: string };
}

async function refused(client: Client, name: string, args: Args) {
  const result = await client.callTool({ name, arguments: args });
  if (!result.isError) throw new Error(`${name} answered`);
  const [first] = result.content;
  return first?.type === "text" ? first.text : "";
}

/** The one account of a budget: its id says which budget it is. */
async function accountIn(client: Client, budget: string) {
  const said = await answer<{ accounts: { id: string }[] }>(
    client,
    "list_accounts",
    { budget },
  );
  expect(said.budget).toBe(budget);
  expect(said.accounts).toHaveLength(1);
  return said.accounts[0]?.id;
}

const ALL = [
  [() => k, HOME, userK.home],
  [() => k, SHOP, userK.shop],
  [() => l, HOME, userL.home],
  [() => l, SHOP, userL.shop],
] as const;

/** How many sync messages Actual's server has for each of the four. */
const stored = () =>
  Promise.all(
    ALL.map(async ([, , { syncId, cloudFileId }]) => {
      const { messages } = await readStoredBudget(
        actualContainer(),
        syncId,
        cloudFileId,
      );
      return messages;
    }),
  );

const workerStarts = () =>
  logLines(server.stderr()).filter(
    ({ message }) => message === "Started a worker.",
  ).length;

const NEW = {
  account: "Checking",
  amount: "12.34",
  direction: "out",
  category: "Food",
};

describe("two people with two budgets each", () => {
  it("are told their own names, and which they may change", async () => {
    expect(await answer(k, "list_budgets", {})).toEqual({
      budgets: [
        { name: HOME, canChange: true },
        { name: SHOP, canChange: false },
      ],
    });
    expect(await answer(l, "list_budgets", {})).toEqual({
      budgets: [
        { name: HOME, canChange: true },
        { name: SHOP, canChange: true },
      ],
    });
  });

  it("read the one they name, also all of them at once", async () => {
    const calls = [...ALL, ...ALL].map(async ([client, name, seeded]) => ({
      got: await accountIn(client(), name),
      wanted: seeded.accountIds.checking,
    }));
    for (const { got, wanted } of await Promise.all(calls)) {
      expect(got).toBe(wanted);
    }
  });

  it("are refused without a name, or with one they don't have, asking Actual nothing", async () => {
    const before = await stored();
    const [asked, started] = [proxy.requests.length, workerStarts()];
    const add = { ...NEW, date: "2026-11-01", requestKey: `${KEYS_USED}-0` };
    for (const args of [{}, { budget: "Household" }, { budget: "" }]) {
      for (const [tool, more] of [
        ["list_accounts", {}],
        ["create_transaction", add],
      ] as const) {
        const said = await refused(l, tool, { ...more, ...args });
        expect(said).toContain(`"${HOME}", "${SHOP}"`);
      }
    }
    expect([proxy.requests.length, workerStarts()]).toEqual([asked, started]);
    expect(await stored()).toEqual(before);
  });

  it("take turns with themselves, whichever budget, and not with each other", async () => {
    const { held } = proxy.holdNext(DOWNLOAD_PATH);
    const first = accountIn(l, HOME);
    await heldDuring(held, first);
    const started = workerStarts();
    let done = false;
    const second = accountIn(l, SHOP).finally(() => {
      done = true;
    });
    expect(await accountIn(k, SHOP)).toBe(userK.shop.accountIds.checking);
    // User K's was the one worker since: user L's other budget waits.
    expect(workerStarts()).toBe(started + 1);
    expect(done).toBe(false);
    proxy.release();
    expect(await first).toBe(userL.home.accountIds.checking);
    expect(await second).toBe(userL.shop.accountIds.checking);
  });
});

/** Which of the four budgets got anything from `use`. */
async function changedBy(use: () => Promise<unknown>) {
  const before = await stored();
  await use();
  const after = await stored();
  return after.map((count, index) => count > (before[index] ?? 0));
}

const daysRows = async (client: Client, budget: string, day: string) =>
  (
    await answer<{ transactions: { id: string }[] }>(
      client,
      "search_transactions",
      { budget, start: day, end: day },
    )
  ).transactions;

interface Added {
  readonly created: boolean;
  readonly transaction: { readonly id: string };
}

describe("a change", () => {
  it("reaches the budget it names, and none of the other three", async () => {
    const changed = await changedBy(async () => {
      const said = await answer<Added>(k, "create_transaction", {
        ...NEW,
        budget: HOME,
        date: "2026-11-02",
        requestKey: `${KEYS_USED}-1`,
      });
      expect(said).toMatchObject({ budget: HOME, created: true });
      expect(logLines(server.stderr())).toContainEqual(
        expect.objectContaining({
          event: "write",
          principal: "user-k",
          budget: budgetId(userK.home.syncId),
          ids: [said.transaction.id],
        }),
      );
    });
    expect(changed).toEqual([true, false, false, false]);
  });

  it("is refused where changes are off, whatever the other allows", async () => {
    const started = workerStarts();
    const changed = await changedBy(async () => {
      const args = { ...NEW, budget: SHOP, date: "2026-11-03" };
      const key = { requestKey: `${KEYS_USED}-2` };
      const said = await refused(k, "create_transaction", { ...args, ...key });
      expect(said).toMatch(/^writes-off: .*Side Business/);
    });
    expect(changed).toEqual([false, false, false, false]);
    expect(workerStarts()).toBe(started);
  });

  it("repeated with its key in the other budget is refused; there, it finds the first", async () => {
    const day = "2026-11-04";
    const args = { ...NEW, date: day, requestKey: `${KEYS_USED}-3` };
    const first = await answer<Added>(l, "create_transaction", {
      ...args,
      budget: HOME,
    });
    const changed = await changedBy(async () => {
      expect(
        await refused(l, "create_transaction", { ...args, budget: SHOP }),
      ).toMatch(/^request-key-used/);
      expect(
        await answer(l, "create_transaction", { ...args, budget: HOME }),
      ).toEqual({ ...first, created: false });
    });
    expect(changed).toEqual([false, false, false, false]);
    expect(await daysRows(l, SHOP, day)).toEqual([]);
  });

  it("asked of both budgets at once with one key is made in one", async () => {
    const day = "2026-11-05";
    const args = { ...NEW, date: day, requestKey: `${KEYS_USED}-4` };
    const results = await Promise.all(
      [HOME, SHOP].map((budget) =>
        l.callTool({
          name: "create_transaction",
          arguments: { ...args, budget },
        }),
      ),
    );
    expect(results.filter(({ isError }) => isError)).toHaveLength(1);
    const rows = [
      ...(await daysRows(l, HOME, day)),
      ...(await daysRows(l, SHOP, day)),
    ];
    expect(rows).toHaveLength(1);
  });

  it("whose answer was lost keeps its key for the budget it was for", async () => {
    const day = "2026-11-06";
    const args = { ...NEW, date: day, requestKey: `${KEYS_USED}-5` };
    const opening = proxy.holdNext(SYNC_PATH);
    const cut = refused(l, "create_transaction", { ...args, budget: HOME });
    await heldDuring(opening.held, cut);
    const sending = proxy.holdNext(SYNC_PATH);
    proxy.release();
    await heldDuring(sending.held, cut);
    proxy.releaseLosingAnswer();
    expect(await cut).toMatch(/^write-unconfirmed: .*Our Household/);
    expect(
      await refused(l, "create_transaction", { ...args, budget: SHOP }),
    ).toMatch(/^request-key-used/);
    expect(
      await answer<Added>(l, "create_transaction", { ...args, budget: HOME }),
    ).toMatchObject({ created: false });
    expect(await daysRows(l, SHOP, day)).toEqual([]);
  });

  it("refused before anything was saved can go to the right budget", async () => {
    const args = {
      ...NEW,
      date: "2026-11-07",
      requestKey: `${KEYS_USED}-6`,
    };
    const wrong = { ...args, budget: HOME, category: "Not There" };
    expect(await refused(l, "create_transaction", wrong)).toMatch(/^not-found/);
    expect(
      await answer<Added>(l, "create_transaction", { ...args, budget: SHOP }),
    ).toMatchObject({ budget: SHOP, created: true });
  });
});

const SECRETS = [
  userK.home.apiKey,
  userK.shop.encryptionPassword ?? "",
  userL.home.apiKey,
  userL.shop.apiKey,
];

/** Neither a secret nor what a person calls a budget, nor a request's key. */
function expectNothingPrivate(log: string) {
  expect(leakedSecrets(log, [...SECRETS, HOME, SHOP, KEYS_USED])).toEqual([]);
}

it("the log says which budget by its id, and never by its name", () => {
  const lines = logLines(server.stderr());
  for (const [principal, { home, shop }] of [
    ["user-k", userK],
    ["user-l", userL],
  ] as const) {
    const said = lines
      .filter((line) => line.principal === principal && line.event !== "start")
      .map(({ budget }) => budget);
    // Those without one are list_budgets, which is about none.
    expect(new Set(said.filter((id) => id !== undefined))).toEqual(
      new Set([budgetId(home.syncId), budgetId(shop.syncId)]),
    );
  }
  expectNothingPrivate(server.stderr());
});

describe("over stdio", () => {
  const env = () => ({
    [ENV.principalsFile]: join(place.dir, "principals.json"),
    [ENV.principal]: "user-k",
  });

  it("one person's budgets are both served, and nobody else's", async () => {
    const stdio = await startServer(env());
    try {
      const budgets: [string, SeededPerson][] = [
        [HOME, userK.home],
        [SHOP, userK.shop],
      ];
      for (const [name, { accountIds }] of budgets) {
        expect(await accountIn(stdio.client, name)).toBe(accountIds.checking);
      }
      expect(stdio.client.getInstructions()).toContain("several budgets");
      expect(stdio.stdoutProblems()).toEqual([]);
      expectNothingPrivate(stdio.stderr());
    } finally {
      await stdio.close();
    }
  });

  it("one that doesn't open stops the start, which says which by its place", async () => {
    const path = join(place.dir, "wrong-password.json");
    const [entry] = entries(proxy.url);
    await writeFile(join(place.dir, "wrong"), "not the password");
    const [home, shop] = entry?.budgets ?? [];
    await writeFile(
      path,
      JSON.stringify({
        principals: [
          {
            ...entry,
            budgets: [home, { ...shop, encryptionPasswordFile: "wrong" }],
          },
        ],
      }),
    );
    const { code, stderr } = await runToExit({
      ...env(),
      [ENV.principalsFile]: path,
    });
    expect(code).toBe(1);
    expect(logLines(stderr)).toContainEqual(
      expect.objectContaining({
        event: "start",
        code: "encryption-failed",
        budget: budgetId(userK.shop.syncId),
        message: expect.stringMatching(/It is budgets\[1\] in the entry\.$/),
      }),
    );
    expectNothingPrivate(stderr);
  });
});
