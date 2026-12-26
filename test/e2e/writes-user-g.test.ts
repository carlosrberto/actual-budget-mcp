// A change on an encrypted budget in yen, and one whose sending fails: the
// request that never reaches Actual, and the one whose answer is lost.
// User G's budget is this file's alone.

import { setTimeout as sleep } from "node:timers/promises";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createLocalBudgetSource } from "../../src/actual/index.js";
import { ENV } from "../../src/config.js";
import {
  type HoldProxy,
  SYNC_PATH,
  startHoldProxy,
} from "../harness/hold-proxy.js";
import {
  connectionFor,
  context,
  heldDuring,
  libraryHoldsToken,
  tempRoot,
} from "./helpers.js";
import { logLines } from "./mcp.js";
import { type Writer, writer } from "./writes.js";

const { userG, serverUrl } = context();

let proxy: HoldProxy;
let g: Writer;
beforeAll(async () => {
  proxy = await startHoldProxy(serverUrl);
  g = await writer(userG, { [ENV.serverUrl]: proxy.url });
});
afterAll(async () => {
  await g?.server.close();
  await proxy?.close();
});

const NEW = { account: "Wallet", amount: "1000", direction: "out" };

it("adds whole yen, encrypted, and reads them back", async () => {
  const { transaction } = await g.call("create_transaction", {
    ...NEW,
    date: "2026-12-01",
    payee: "Noodle Bar",
    category: "Food",
    requestKey: "g-create-1",
  });
  expect(transaction.amount).toEqual({ cents: -100000, formatted: "-¥1,000" });
  expect(await g.rows({ start: "2026-12-01", end: "2026-12-01" })).toEqual([
    transaction,
  ]);
});

it("refuses decimals of a yen", async () => {
  const before = await g.messages();
  expect(
    await g.refused("create_transaction", {
      ...NEW,
      date: "2026-12-02",
      amount: "7.15",
      requestKey: "g-create-2",
    }),
  ).toContain("no decimals");
  expect(await g.messages()).toBe(before);
});

/**
 * Makes a change, and ends the request that sends it with `end`. The
 * first sync is the open's.
 */
async function cutShort(
  tool: string,
  args: Record<string, unknown>,
  end: () => void,
) {
  const opening = proxy.holdNext(SYNC_PATH);
  const refused = g.refused(tool, args);
  await heldDuring(opening.held, refused);
  const sending = proxy.holdNext(SYNC_PATH);
  proxy.release();
  await heldDuring(sending.held, refused);
  end();
  return refused;
}

it.each([
  ["never reached Actual", "2026-12-03", () => proxy.refuse(), true],
  [
    "reached it, its answer lost",
    "2026-12-04",
    () => proxy.releaseLosingAnswer(),
    false,
  ],
])(
  "says that a change that %s may be saved, and a repeat finds out",
  async (_, date, end, createdByRepeat) => {
    const args = { ...NEW, date, requestKey: `g-cut-${date}` };
    const before = await g.messages();
    const said = await cutShort("create_transaction", args, end);
    expect(said).toContain("write-unconfirmed");
    expect(said).toContain("never saved twice");
    expect((await g.messages()) === before).toBe(createdByRepeat);

    const { created, transaction } = await g.call("create_transaction", args);
    expect(created).toBe(createdByRepeat);
    expect(await g.rows({ start: date, end: date })).toEqual([transaction]);
  },
);

const LOST = [
  ["never reached Actual", () => proxy.refuse(), true],
  ["reached it, its answer lost", () => proxy.releaseLosingAnswer(), false],
] as const;

/** Adds one to change, and says what it is as the tools take it. */
async function added(date: string, requestKey: string, allowDuplicate = false) {
  const { transaction } = await g.call("create_transaction", {
    ...NEW,
    date,
    requestKey,
    allowDuplicate,
  });
  return {
    transactionId: transaction.id,
    current: {
      account: "Wallet",
      date,
      amountCents: -100000,
      payee: null,
      category: null,
      notes: null,
    },
  };
}

it.each(LOST)(
  "says that an update that %s may be saved, and a repeat finds out",
  async (_, end, changedByRepeat) => {
    const date = changedByRepeat ? "2026-12-10" : "2026-12-11";
    const row = await added(date, `g-update-${date}`);
    const args = { ...row, changes: { amount: "2000", direction: "out" } };
    const said = await cutShort("update_transaction", args, end);
    expect(said).toContain("write-unconfirmed");
    const { changed } = await g.call("update_transaction", args);
    expect(changed).toBe(changedByRepeat);
    expect(await g.rows({ start: date, end: date })).toMatchObject([
      { id: row.transactionId, amount: { cents: -200000 } },
    ]);
  },
);

it.each(LOST)(
  "says that a delete that %s may be saved, and a repeat finds out",
  async (_, end, deletedByRepeat) => {
    const date = deletedByRepeat ? "2026-12-12" : "2026-12-13";
    const row = await added(date, `g-delete-${date}`);
    const said = await cutShort("delete_transaction", row, end);
    expect(said).toContain("write-unconfirmed");
    const { deleted } = await g.call<{ deleted: boolean }>(
      "delete_transaction",
      row,
    );
    expect(deleted).toBe(deletedByRepeat);
    expect(await g.rows({ start: date, end: date })).toEqual([]);
  },
);

it.each(LOST)(
  "says that marking several that %s may be saved, and a repeat finds out",
  async (_, end, changedByRepeat) => {
    const date = changedByRepeat ? "2026-12-14" : "2026-12-15";
    const rows = [
      await added(date, `g-clear-1-${date}`),
      await added(date, `g-clear-2-${date}`, true),
    ];
    const args = {
      cleared: true,
      transactions: rows.map(({ transactionId }) => ({
        transactionId,
        date,
        amountCents: -100000,
      })),
    };
    const said = await cutShort("update_transactions_cleared", args, end);
    expect(said).toContain("write-unconfirmed");
    const { changedCount } = await g.call<{ changedCount: number }>(
      "update_transactions_cleared",
      args,
    );
    // All of them or none, whichever it was.
    expect(changedCount).toBe(changedByRepeat ? 2 : 0);
    const now = await g.rows({ start: date, end: date });
    expect(now.map(({ cleared }) => cleared)).toEqual([true, true]);
  },
);

it("in the adapter: one change per open, and no session left after it", async () => {
  const source = createLocalBudgetSource(connectionFor(userG), {
    tempRoot: await tempRoot(),
    writes: true,
  });
  const editor = await source.openToEdit();
  const asked = {
    id: "5f0c6a1e-0000-4000-8000-000000000001",
    accountId: userG.accountIds.wallet ?? "",
    date: "2026-12-06",
    amount: -100,
    payee: null,
    categoryId: null,
    notes: null,
    cleared: false,
  };
  expect((await editor.createTransaction(asked)).changed).toBe(true);
  expect(await libraryHoldsToken()).toBe(false);
  const saved = await g.messages();
  await expect(
    editor.createTransaction({ ...asked, id: asked.id.replace("1e", "2e") }),
  ).rejects.toMatchObject({ code: "invalid-request" });
  // Longer than the library's delay before a sync of its own (1 s).
  await sleep(2500);
  await editor.close();
  expect(await g.messages()).toBe(saved);
});

it("reconciles in whole yen, encrypted, and refuses decimals of one", async () => {
  const wallet = { account: "Wallet" };
  type Standing = {
    readonly clearedBalance: { readonly cents: number };
    readonly toLockCount: number;
    readonly lastReconciled: string | null;
  };
  const before = await g.call<Standing>("get_account_reconciliation", wallet);
  const { toLockCount } = before;
  expect(toLockCount).toBeGreaterThan(0);
  const yen = String(before.clearedBalance.cents / 100);
  const stored = await g.messages();
  for (const [tool, more] of [
    ["get_account_reconciliation", {}],
    ["reconcile_account", { toLockCount }],
  ] as const) {
    const args = { ...wallet, bankBalance: `${yen}.50`, ...more };
    expect(await g.refused(tool, args)).toContain("no decimals");
  }
  expect(await g.messages()).toBe(stored);

  const args = { ...wallet, bankBalance: yen, toLockCount };
  expect(await g.call<object>("reconcile_account", args)).toMatchObject({
    changed: true,
    lockedCount: toLockCount,
    matchesBank: true,
  });
  expect(await g.messages()).toBe(stored + toLockCount + 1);
  const after = await g.call<Standing>("get_account_reconciliation", wallet);
  expect(after).toMatchObject({
    clearedBalance: before.clearedBalance,
    toLockCount: 0,
    lastReconciled: expect.any(String),
  });
});

it("logged each unconfirmed change as a warning, with its ids", () => {
  const writes = logLines(g.server.stderr()).filter(
    (line) => line.event === "write" && line.outcome === "failed",
  );
  expect(writes).toHaveLength(8);
  for (const line of writes) {
    expect(line).toMatchObject({ level: "warn", code: "write-unconfirmed" });
    expect(line.ids).toHaveLength(
      line.tool === "update_transactions_cleared" ? 2 : 1,
    );
  }
});
