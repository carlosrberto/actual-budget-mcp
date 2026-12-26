// Reconciling an account, through MCP against the real Actual: what it
// locks and nothing else, what it refuses, that the locks and the date reach
// Actual together, and a repeat after an answer was lost. User I's budget is
// this file's alone.

import { rm } from "node:fs/promises";
import * as api from "@actual-app/api";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ENV } from "../../src/config.js";
import {
  type HoldProxy,
  SYNC_PATH,
  startHoldProxy,
} from "../harness/hold-proxy.js";
import { USER_I_CHECKING } from "../seed/user-i.js";
import { context, heldDuring, tempRoot } from "./helpers.js";
import { leakedSecrets, loggedText, logLines } from "./mcp.js";
import { type Row, type Writer, writer } from "./writes.js";

type Args = Record<string, unknown>;
type Library = Awaited<ReturnType<typeof api.init>>;
interface Standing {
  readonly clearedBalance: { readonly cents: number };
  readonly unclearedBalance: { readonly cents: number };
  readonly toLockCount: number;
  readonly lastReconciled: string | null;
  readonly difference?: { readonly cents: number };
}
interface Reconciled extends Standing {
  readonly changed: boolean;
  readonly matchesBank: boolean;
  readonly lockedCount: number;
  readonly previousLastReconciled: string | null;
}

const { userI, serverUrl } = context();
const idOf = (key: string) => userI.accountIds[key] as string;

let proxy: HoldProxy;
let i: Writer;
beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
  i = await writer(userI, { [ENV.serverUrl]: proxy.url });
});
afterAll(async () => {
  await i?.server.close();
  await proxy?.close();
});

const standing = (account: string, bankBalance?: string) =>
  i.call<Standing>("get_account_reconciliation", {
    account,
    ...(bankBalance === undefined ? {} : { bankBalance }),
  });
const reconcile = (args: Args) => i.call<Reconciled>("reconcile_account", args);

/** Every row of the budget, by id, as a fresh download has it. */
async function everyRow(): Promise<Map<string, Row>> {
  const rows: Row[] = [];
  for (const account of ["Checking", "Savings", "Card", "House", "Odd"]) {
    rows.push(...(await i.rows({ account })));
  }
  return new Map(rows.map((row) => [row.id, row]));
}

/** Refused, with Actual's server as it was, the account's date too. */
async function refused(args: Args): Promise<string> {
  const before = await i.messages();
  const said = await i.refused("reconcile_account", args);
  expect(await i.messages()).toBe(before);
  return said;
}

/** Uses the budget as Actual's app would, from this test's own process. */
async function inActual<T>(use: (library: Library) => Promise<T>): Promise<T> {
  const dataDir = await tempRoot();
  try {
    const library = await api.init({
      serverURL: serverUrl,
      sessionToken: userI.apiKey,
      dataDir,
      verbose: false,
    });
    await api.downloadBudget(userI.syncId);
    const answer = await use(library);
    await api.sync();
    await api.shutdown();
    return answer;
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

const { cleared, uncleared, toLockCount } = USER_I_CHECKING;
const CHECKING = { account: "Checking", bankBalance: "916.00", toLockCount };

it("says where an account stands, as Actual's app does, and the difference", async () => {
  expect(await standing("Checking")).toMatchObject({
    clearedBalance: { cents: cleared },
    unclearedBalance: { cents: uncleared },
    toLockCount,
    lastReconciled: null,
  });
  expect((await standing("Checking", "920")).difference).toMatchObject({
    cents: 400,
  });
  expect((await standing("Checking", "916.00")).difference?.cents).toBe(0);
  // The app's own queries (`getClearedBalance`, `lockTransactions`).
  const app = await inActual(async () => {
    const account = idOf("checking");
    const sum = (await api.aqlQuery(
      api
        .q("transactions")
        .filter({ cleared: true, account })
        .options({ splits: "none" })
        .calculate({ $sum: "$amount" }),
    )) as { data: number };
    const lock = (await api.aqlQuery(
      api
        .q("transactions")
        .filter({ cleared: true, reconciled: false, account })
        .select("*")
        .options({ splits: "grouped" }),
    )) as { data: unknown[] };
    return { cleared: sum.data, toLock: lock.data.length };
  });
  expect(app).toEqual({ cleared, toLock: toLockCount });
});

it.each<[string, Args, RegExp]>([
  ["another balance", { bankBalance: "920.00" }, /balances-differ.*\$4\.00/],
  ["the balance with everything", { bankBalance: "898.00" }, /-\$18\.00/],
  ["the opposite balance", { bankBalance: "-916.00" }, /opposite sign/],
  ["one fewer to lock", { toLockCount: 4 }, /changed-since.*to lock: 5/],
  ["one more to lock", { toLockCount: 6 }, /changed-since.*to lock: 5/],
  ["none to lock", { toLockCount: 0 }, /changed-since.*to lock: 5/],
  [
    "a closed account",
    { account: "Old Account", bankBalance: "0", toLockCount: 2 },
    /closed/,
  ],
  ["an account nobody has", { account: "Nowhere" }, /not-found/],
])(
  "refuses %s, and saves nothing, the date included",
  async (_, wrong, why) => {
    expect(await refused({ ...CHECKING, ...wrong })).toMatch(why);
    expect(await standing("Checking")).toMatchObject({
      toLockCount,
      lastReconciled: null,
    });
  },
);

it("locks what is cleared in that account, a split with its parts, and sets the date, in one request", async () => {
  const before = await everyRow();
  const stored = await i.messages();
  const started = Date.now();
  const asked = proxy.requests.length;
  const answer = await reconcile(CHECKING);
  const syncs = proxy.requests
    .slice(asked)
    .filter((line) => line.endsWith(SYNC_PATH));
  // The open's, and the one that sends the change.
  expect(syncs).toHaveLength(2);
  // The date, the five, and the two parts of the split: one field of each.
  expect(await i.messages()).toBe(stored + 8);
  expect(answer).toMatchObject({
    changed: true,
    matchesBank: true,
    lockedCount: 5,
    toLockCount: 0,
    previousLastReconciled: null,
    clearedBalance: { cents: cleared },
    unclearedBalance: { cents: uncleared },
  });
  const at = Date.parse(answer.lastReconciled ?? "");
  expect(at).toBeGreaterThanOrEqual(started);
  expect(at).toBeLessThanOrEqual(Date.now());

  const after = await everyRow();
  expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
  const changed: Row[] = [];
  for (const [id, row] of before) {
    const locks =
      row.account === "Checking" && row.cleared && row.reconciled !== true;
    expect(after.get(id)).toEqual(locks ? { ...row, reconciled: true } : row);
    if (locks) changed.push(row);
  }
  // Four plain ones (one a side of a transfer) and the split's two parts.
  expect(changed).toHaveLength(6);
  expect(changed.filter((row) => row.split !== undefined)).toHaveLength(2);
  const sides = [...after.values()].filter((row) => row.transferTo);
  expect(sides).toHaveLength(2);
  expect(sides.map((row) => [row.account, row.reconciled ?? false])).toEqual(
    expect.arrayContaining([
      ["Checking", true],
      ["Savings", false],
    ]),
  );

  // The whole of the split too, which a search doesn't list.
  const whole = changed.find((row) => row.split)?.split?.id ?? "";
  const [stateOfWhole] = await inActual(async () => {
    const { data } = (await api.aqlQuery(
      api
        .q("transactions")
        .filter({ id: whole })
        .select(["cleared", "reconciled"])
        .options({ splits: "all" }),
    )) as { data: unknown[] };
    return data;
  });
  expect(stateOfWhole).toMatchObject({ cleared: true, reconciled: true });
  // And no other account has a date.
  for (const account of ["Savings", "Card", "House"]) {
    expect((await standing(account)).lastReconciled).toBeNull();
  }
});

it("changes nothing for the same call again, and says what is there", async () => {
  const { lastReconciled } = await standing("Checking");
  const stored = await i.messages();
  expect(await reconcile(CHECKING)).toMatchObject({
    changed: false,
    matchesBank: true,
    lockedCount: 0,
    toLockCount: 0,
    lastReconciled,
  });
  expect(await i.messages()).toBe(stored);
});

it("sets the date alone when there is nothing to lock", async () => {
  const { lastReconciled } = await standing("Checking");
  const stored = await i.messages();
  const answer = await reconcile({ ...CHECKING, toLockCount: 0 });
  expect(await i.messages()).toBe(stored + 1);
  expect(answer).toMatchObject({
    changed: true,
    lockedCount: 0,
    previousLastReconciled: lastReconciled,
  });
  expect(Date.parse(answer.lastReconciled ?? "")).toBeGreaterThan(
    Date.parse(lastReconciled ?? ""),
  );
});

it("reconciles a credit card, whose balance is money owed", async () => {
  const card = { account: "Card", bankBalance: "250.00", toLockCount: 2 };
  expect(await refused(card)).toMatch(/negative balance/);
  expect(await reconcile({ ...card, bankBalance: "-250.00" })).toMatchObject({
    lockedCount: 2,
    clearedBalance: { cents: -25000 },
  });
});

it("reconciles an off-budget account, after a cleared transaction for the difference", async () => {
  const house = { account: "House", bankBalance: "9012.50" };
  expect((await standing("House", "9012.50")).difference?.cents).toBe(1250);
  expect(await refused({ ...house, toLockCount: 1 })).toMatch(/\$12\.50/);
  await i.call("create_transaction", {
    account: "House",
    date: "2026-12-01",
    amount: "12.50",
    direction: "in",
    cleared: true,
    requestKey: "i-house-adjust",
  });
  expect(await reconcile({ ...house, toLockCount: 2 })).toMatchObject({
    lockedCount: 2,
    clearedBalance: { cents: 901250 },
  });
});

it.each([
  ["never reached Actual", "Jar", "30.00", () => proxy.refuse(), true],
  [
    "reached it, its answer lost",
    "Tin",
    "40.00",
    () => proxy.releaseLosingAnswer(),
    false,
  ],
])(
  "saves the locks and the date, or neither, when a call that %s; a repeat finds out",
  async (_, account, bankBalance, end, doneByRepeat) => {
    const args = { account, bankBalance, toLockCount: 1 };
    const stored = await i.messages();
    const opening = proxy.holdNext(SYNC_PATH);
    const failing = i.refused("reconcile_account", args);
    await heldDuring(opening.held, failing);
    const sending = proxy.holdNext(SYNC_PATH);
    proxy.release();
    await heldDuring(sending.held, failing);
    // Nothing is there until that one request, which has both.
    expect(await i.messages()).toBe(stored);
    end();
    expect(await failing).toContain("write-unconfirmed");
    expect(await i.messages()).toBe(stored + (doneByRepeat ? 0 : 2));

    const now = await standing(account);
    expect(now.toLockCount).toBe(doneByRepeat ? 1 : 0);
    expect(now.lastReconciled === null).toBe(doneByRepeat);

    const again = await reconcile(args);
    expect(again.changed).toBe(doneByRepeat);
    expect(again.toLockCount).toBe(0);
    if (!doneByRepeat) expect(again.lastReconciled).toBe(now.lastReconciled);
    expect(await i.messages()).toBe(stored + 2);
  },
);

it("says that the account no longer matches when someone changed it meanwhile", async () => {
  const [spent] = await i.rows({ account: "Shared", start: "2026-11-12" });
  const opening = proxy.holdNext(SYNC_PATH);
  const answering = reconcile({
    account: "Shared",
    bankBalance: "15.00",
    toLockCount: 2,
  });
  await heldDuring(opening.held, answering);
  const sending = proxy.holdNext(SYNC_PATH);
  proxy.release();
  await heldDuring(sending.held, answering);
  // Checked and about to be sent: another copy marks one uncleared.
  await inActual(() =>
    api.updateTransaction(spent?.id ?? "", { cleared: false }),
  );
  proxy.release();
  expect(await answering).toMatchObject({
    changed: true,
    lockedCount: 2,
    matchesBank: false,
    clearedBalance: { cents: 2000 },
  });
});

it("gives a split's part its whole's state, and refuses one stored in another account", async () => {
  const parts = await i.rows({ account: "Odd", start: "2026-11-11" });
  const [first] = parts;
  const store = (fields: object) =>
    inActual((library) =>
      library.send("transactions-batch-update", {
        updated: [{ id: first?.id ?? "", ...fields }],
        runTransfers: false,
      }),
    );
  const odd = { account: "Odd", bankBalance: "6.00", toLockCount: 2 };
  await store({ cleared: false, account: idOf("savings") });
  const said = await refused(odd);
  expect(said).toContain("The split of 2026-11-11 for -$4.00");
  expect(said).toContain(first?.split?.id);
  // As it says: any edit of the whole in Actual puts the part back.
  await inActual(() =>
    api.updateTransaction(first?.split?.id ?? "", { notes: "checked" }),
  );
  await store({ cleared: false });
  expect((await standing("Odd")).clearedBalance.cents).toBe(600);
  expect(await reconcile(odd)).toMatchObject({ lockedCount: 2 });
  expect(await i.rows({ account: "Odd", start: "2026-11-11" })).toEqual(
    parts.map((part) => ({
      ...part,
      cleared: true,
      reconciled: true,
      split: { ...part.split, notes: "checked" },
    })),
  );
});

it("locks years of transactions in one request", async () => {
  const COUNT = 5000;
  await inActual(() =>
    api.addTransactions(
      idOf("ledger"),
      Array.from({ length: COUNT }, (_, index) => ({
        date: `20${20 + (index % 6)}-0${1 + (index % 9)}-15`,
        amount: 1,
        cleared: true,
      })),
    ),
  );
  const stored = await i.messages();
  const asked = proxy.requests.length;
  expect(
    await reconcile({
      account: "Ledger",
      bankBalance: "60.00",
      toLockCount: COUNT + 1,
    }),
  ).toMatchObject({ lockedCount: COUNT + 1, toLockCount: 0 });
  expect(await i.messages()).toBe(stored + COUNT + 2);
  expect(
    proxy.requests.slice(asked).filter((line) => line.endsWith(SYNC_PATH)),
  ).toHaveLength(2);
});

it("logged each by its account's id, and nothing of what was asked", () => {
  const text = i.server.stderr();
  const writes = logLines(text).filter(
    (line) => line.event === "write" && line.tool === "reconcile_account",
  );
  expect(writes.map(({ outcome, ids }) => [outcome, ids])).toEqual([
    ["ok", [idOf("checking")]],
    ["ok", [idOf("checking")]],
    ["ok", [idOf("card")]],
    ["ok", [idOf("house")]],
    ["failed", [idOf("jar")]],
    ["ok", [idOf("jar")]],
    ["failed", [idOf("tin")]],
    ["ok", [idOf("shared")]],
    ["ok", [idOf("odd")]],
    ["ok", [idOf("ledger")]],
  ]);
  const said = loggedText(text);
  for (const word of ["Checking", "916", "9012", "250.00", "25000", "-$4.00"]) {
    expect(said).not.toContain(word);
  }
  expect(leakedSecrets(text, [userI.apiKey])).toEqual([]);
  expect(i.server.stdoutProblems()).toEqual([]);
});
