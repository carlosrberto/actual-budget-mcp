// Splits, transfers, the schedule a new transaction pays, updates and
// deletes, through MCP against the real Actual: each is read back from a
// fresh download, and each refusal leaves the server's copy as it was.
// User H's budget is this file's alone.

import { rm } from "node:fs/promises";
import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SearchTransactionsOutput } from "../../src/tools/search-transactions.js";
import { today } from "../seed/apply.js";
import { USER_H_DUE } from "../seed/user-h.js";
import { context, tempRoot } from "./helpers.js";
import { leakedSecrets, loggedText, logLines } from "./mcp.js";
import { type Changed, type Row, type Writer, writer } from "./writes.js";

type Args = Record<string, unknown>;
type Library = Awaited<ReturnType<typeof api.init>>;
interface Link {
  readonly schedule: { readonly id: string; readonly name: string } | null;
  readonly scheduleNotChecked?: true;
}
type Created = Changed & Link & { readonly parts?: readonly Row[] };
type Moved = Link & {
  readonly created: boolean;
  readonly from: Row;
  readonly to: Row;
};
type Updated = Changed & { readonly previous: Row };
interface Deleted {
  readonly deleted: boolean;
  readonly transaction: Row | null;
}

const { userH } = context();

let h: Writer;
beforeAll(async () => {
  h = await writer(userH);
});
afterAll(async () => {
  await h?.server.close();
});

/** Runs `use`, and checks that Actual's server got nothing from it. */
async function leavingNoTrace<T>(use: () => Promise<T>): Promise<T> {
  const before = await h.messages();
  const answer = await use();
  expect(await h.messages()).toBe(before);
  return answer;
}

const on = (day: string, account?: string) =>
  h.rows({ start: day, end: day, ...(account && { account }) });

async function only(day: string, account = "Checking"): Promise<Row> {
  const rows = await on(day, account);
  expect(rows).toHaveLength(1);
  return rows[0] as Row;
}

/** Uses the budget as Actual's app would, from this test's own process. */
async function inActual(use: (library: Library) => Promise<unknown>) {
  const dataDir = await tempRoot();
  try {
    const library = await api.init({
      serverURL: context().serverUrl,
      sessionToken: userH.apiKey,
      dataDir,
      verbose: false,
    });
    await api.downloadBudget(userH.syncId);
    await use(library);
    await api.sync();
    await api.shutdown();
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

/** What a row is, as `current` takes it. */
const currentOf = (row: Row) => ({
  account: row.account,
  date: row.date,
  amountCents: row.amount.cents,
  payee: row.payee,
  category: row.category,
  notes: row.notes,
});

describe("a schedule due today that posts by itself", () => {
  // First, while nothing has posted them: any plain use of the library would.
  const paid = { account: "Checking", date: today(), direction: "out" };
  const RENT = { ...paid, amount: "43.21", payee: "Landlord" };

  it("is linked to the payment of it: plain, split or transfer", async () => {
    const rent = await h.call<Created>("create_transaction", {
      ...RENT,
      requestKey: "h-rent-1",
    });
    expect(rent.schedule).toMatchObject({ name: "Rent" });
    const box = await h.call<Created>("create_transaction", {
      ...paid,
      amount: "54.32",
      payee: "Farm Box",
      splits: [
        { amount: "50", category: "Food" },
        { amount: "4.32", category: "Fun" },
      ],
      requestKey: "h-weekly-box-1",
    });
    expect(box.schedule).toMatchObject({ name: "Weekly box" });
    const saving = await h.call<Moved>("create_transfer", {
      from: "Checking",
      to: "Savings",
      date: today(),
      amount: "65.43",
      requestKey: "h-saving-1",
    });
    expect(saving.schedule).toMatchObject({ name: "To savings" });

    // A repeat says so too, and sends nothing.
    const again = await leavingNoTrace(() =>
      h.call<Created>("create_transaction", {
        ...RENT,
        requestKey: "h-rent-1",
      }),
    );
    expect(again).toEqual({ ...rent, created: false });
  });

  it("isn't linked to a payment of another amount", async () => {
    const other = await h.call<Created>("create_transaction", {
      ...RENT,
      amount: "99",
      requestKey: "h-rent-2",
    });
    expect(other.schedule).toBeNull();
    expect(other).not.toHaveProperty("scheduleNotChecked");
  });

  it("doesn't add the payment again when Actual runs its schedules", async () => {
    await inActual((library) =>
      library.send("schedule/force-run-service" as never),
    );
    const cents = (await on(today(), "Checking")).map((r) => r.amount.cents);
    const times = (amount: number) =>
      cents.filter((found) => found === amount).length;
    // The one nobody paid was posted: the schedules did run.
    expect(times(USER_H_DUE.gym)).toBe(1);
    expect(times(USER_H_DUE.rent)).toBe(1);
    expect(times(USER_H_DUE.saving)).toBe(1);
    // The split is there by its parts, and its whole wasn't posted.
    expect(times(USER_H_DUE.box)).toBe(0);
    expect([times(-5000), times(-432)]).toEqual([1, 1]);
    expect(
      (await on(today(), "Savings")).map(({ amount }) => amount.cents),
    ).toEqual([-USER_H_DUE.saving]);
  });
});

describe("a split", () => {
  const SPLIT = {
    account: "Checking",
    date: "2026-12-01",
    amount: "12.34",
    direction: "out",
    payee: "Department Store",
    notes: "one receipt",
    splits: [
      { amount: "10", category: "Food", notes: "bread" },
      { amount: "2.34", category: "Fun" },
    ],
    requestKey: "h-split-1",
  };

  it("is added with its parts, and found by a repeat", async () => {
    const answer = await h.call<Created>("create_transaction", SPLIT);
    expect(answer).toMatchObject({
      created: true,
      transaction: { amount: { cents: -1234 }, category: null },
      parts: [
        { amount: { cents: -1000 }, category: "Food", notes: "bread" },
        { amount: { cents: -234 }, category: "Fun", notes: null },
      ],
      schedule: null,
    });
    const rows = await on(SPLIT.date);
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(expect.arrayContaining([...(answer.parts ?? [])]));
    for (const row of rows) {
      expect(row.payee).toBe("Department Store");
      expect(row.split).toEqual({
        id: answer.transaction.id,
        notes: "one receipt",
        amount: answer.transaction.amount,
      });
    }
    // Actual itself finds no split whose parts don't add up.
    await inActual(async () => {
      const id = userH.accountIds.checking ?? "";
      const [whole] = await api.getTransactions(id, SPLIT.date, SPLIT.date);
      expect(whole).toMatchObject({ is_parent: true, amount: -1234 });
      expect(whole?.subtransactions).toHaveLength(2);
      expect((whole as { error?: unknown }).error ?? null).toBeNull();
    });
    const again = await leavingNoTrace(() =>
      h.call<Created>("create_transaction", SPLIT),
    );
    expect(again).toEqual({ ...answer, created: false });
  });

  it("is divided as asked when a rule would split it another way", async () => {
    const args = {
      ...SPLIT,
      date: "2026-12-03",
      payee: "Toy Shop",
      requestKey: "h-split-rule-1",
    };
    const answer = await h.call<Created>("create_transaction", args);
    expect(answer.parts?.map(({ amount }) => amount.cents)).toEqual([
      -1000, -234,
    ]);
    expect(answer.transaction.payee).toBe("Toy Shop");
    // The rule took the payee before a schedule's rule could see it.
    expect(answer).toMatchObject({
      schedule: null,
      scheduleNotChecked: true,
      rulesNotUsed: "split",
    });
    // A repeat, as after a lost answer, runs the rules again and says so
    // too: nothing of it reaches Actual's server.
    const again = await leavingNoTrace(() =>
      h.call<Created>("create_transaction", args),
    );
    expect(again).toEqual({ ...answer, created: false });
  });

  const [bread, rest] = SPLIT.splits;
  it.each<[string, Args, RegExp]>([
    ["parts that don't add up", { amount: "12.35" }, /don't add up/],
    ["a category for the whole", { category: "Food" }, /category of its own/],
    ["one part", { splits: [bread] }, /splits/],
    [
      "a part without a category",
      { splits: [bread, { amount: "2.34" }] },
      /category/,
    ],
    [
      "a part of another category there isn't",
      { splits: [bread, { ...rest, category: "Yachts" }] },
      /not-found/,
    ],
    ["an off-budget account", { account: "House" }, /off budget/],
    ["a closed account", { account: "Old Account" }, /account is closed/],
    ["an account as its payee", { payee: "Savings" }, /is a transfer/],
    [
      "the key of another one",
      { requestKey: SPLIT.requestKey },
      /used for a different/,
    ],
  ])("is refused with %s, and sends nothing", async (_, change, said) => {
    const answer = await leavingNoTrace(() =>
      h.refused("create_transaction", {
        ...SPLIT,
        notes: "another",
        date: "2026-12-02",
        requestKey: "h-split-refused",
        ...change,
      }),
    );
    expect(answer).toMatch(said);
  });
});

describe("create_transfer", () => {
  const MOVE = {
    from: "Checking",
    to: "Savings",
    date: "2026-12-05",
    amount: "50",
    notes: "for later",
    cleared: true,
    requestKey: "h-move-1",
  };

  it("adds both sides, linked, and a repeat finds them", async () => {
    const answer = await h.call<Moved>("create_transfer", MOVE);
    expect(answer).toMatchObject({
      created: true,
      from: {
        account: "Checking",
        transferTo: "Savings",
        amount: { cents: -5000 },
        category: null,
        notes: "for later",
        cleared: true,
      },
      to: {
        account: "Savings",
        cleared: true,
        transferTo: "Checking",
        amount: { cents: 5000 },
      },
    });
    expect(await only(MOVE.date)).toEqual(answer.from);
    expect(await only(MOVE.date, "Savings")).toEqual(answer.to);
    const again = await leavingNoTrace(() =>
      h.call<Moved>("create_transfer", MOVE),
    );
    expect(again).toEqual({ ...answer, created: false });
  });

  it("is a transfer to Actual: deleting one side there deletes the other", async () => {
    const move = { ...MOVE, date: "2026-12-06", requestKey: "h-move-2" };
    const { from } = await h.call<Moved>("create_transfer", move);
    await inActual(() => api.deleteTransaction(from.id));
    expect(await on(move.date)).toEqual([]);
    const said = await leavingNoTrace(() => h.refused("create_transfer", move));
    expect(said).toContain("was deleted since");
  });

  it("has a category on the on-budget side, when it leaves the budget", async () => {
    const { from, to } = await h.call<Moved>("create_transfer", {
      ...MOVE,
      to: "House",
      date: "2026-12-07",
      category: "Fun",
      requestKey: "h-move-3",
    });
    expect(from.category).toBe("Fun");
    expect(to.category).toBeNull();
  });

  it("refuses a likely duplicate on either account, until told that it is another", async () => {
    // A bank import of the side that enters Savings.
    await h.call("create_transaction", {
      account: "Savings",
      date: "2026-12-08",
      amount: "50",
      direction: "in",
      requestKey: "h-import-1",
    });
    const move = { ...MOVE, date: "2026-12-08", requestKey: "h-move-4" };
    const said = await leavingNoTrace(() => h.refused("create_transfer", move));
    expect(said).toContain("possible-duplicate");
    const { created } = await h.call<Moved>("create_transfer", {
      ...move,
      allowDuplicate: true,
    });
    expect(created).toBe(true);
  });

  it.each<[string, Args, RegExp]>([
    ["the same account twice", { to: "Checking" }, /two different/],
    ["a closed account", { to: "Old Account" }, /closed/],
    ["an account there isn't", { from: "Saving" }, /not-found/],
    ["a category within the budget", { category: "Food" }, /only between/],
    ["a category there isn't", { to: "House", category: "x" }, /not-found/],
    ["an amount with a sign", { amount: "-5" }, /digits/],
    ["an amount of 0", { amount: "0" }, /0/],
    ["the key of another", { requestKey: "h-move-1" }, /used for a different/],
  ])("refuses %s, and sends nothing", async (_, change, said) => {
    const answer = await leavingNoTrace(() =>
      h.refused("create_transfer", {
        ...MOVE,
        date: "2026-12-09",
        requestKey: "h-move-refused",
        ...change,
      }),
    );
    expect(answer).toMatch(said);
  });
});

describe("update_transaction", () => {
  const update = (row: Row, changes: Args, current: Args = {}) => ({
    transactionId: row.id,
    current: { ...currentOf(row), ...current },
    changes,
  });

  it("changes each field, and what it answers puts it back", async () => {
    const day = "2026-11-03";
    const before = await only(day);
    const steps: [Args, Partial<Row>, Args][] = [
      [
        { amount: "26.5", direction: "out" },
        { amount: { cents: -2650, formatted: "-$26.50" } },
        { amount: "25", direction: "out" },
      ],
      [{ payee: "Cinema" }, { payee: "Cinema" }, { payee: "Corner Market" }],
      [{ notes: null }, { notes: null }, { notes: "weekly" }],
      [{ account: "Savings" }, { account: "Savings" }, { account: "Checking" }],
    ];
    for (const [to, now, back] of steps) {
      const stored = await h.messages();
      const done = await h.call<Updated>(
        "update_transaction",
        update(before, to),
      );
      expect(done.previous).toEqual(before);
      expect(done.transaction).toEqual({ ...before, ...now });
      // One field of one row, and nothing else.
      expect(await h.messages()).toBe(stored + 1);
      expect(await on(day)).toEqual([done.transaction]);
      await h.call("update_transaction", update(done.transaction, back));
      expect(await only(day)).toEqual(before);
    }
  });

  it("moves the day, with a new payee, in one change", async () => {
    const before = await only("2026-11-03");
    const { transaction } = await h.call<Updated>(
      "update_transaction",
      update(before, { date: "2026-11-02", newPayee: "Book Shop" }),
    );
    expect(transaction).toEqual({
      ...before,
      date: "2026-11-02",
      payee: "Book Shop",
    });
    expect(await on("2026-11-03")).toEqual([]);
    await h.call(
      "update_transaction",
      update(transaction, { date: "2026-11-03", payee: "Corner Market" }),
    );
  });

  it("sends nothing for a repeat, whose `current` is of before", async () => {
    const before = await only("2026-11-03");
    const args = update(before, { notes: "monthly" });
    await h.call("update_transaction", args);
    const again = await leavingNoTrace(() =>
      h.call<Updated>("update_transaction", args),
    );
    expect(again.changed).toBe(false);
  });

  it("changes a part's notes and leaves its amount, and the split whole", async () => {
    const parts = await on("2026-11-07");
    const snacks = parts.find((row) => row.notes === "snacks") as Row;
    await h.call("update_transaction", update(snacks, { notes: "fruit" }));
    expect(await on("2026-11-07")).toEqual(
      parts.map((row) =>
        row.id === snacks.id ? { ...row, notes: "fruit" } : row,
      ),
    );
    for (const changes of [
      { amount: "11", direction: "out" },
      { date: "2026-11-08" },
      { account: "Savings" },
    ]) {
      const now = { ...snacks, notes: "fruit" };
      const said = await leavingNoTrace(() =>
        h.refused("update_transaction", update(now, changes)),
      );
      expect(said).toContain("part of a split");
    }
  });

  it("changes a reconciled one's notes, and nothing else of it", async () => {
    const row = await only("2026-11-09");
    const said = await leavingNoTrace(() =>
      h.refused("update_transaction", update(row, { payee: null })),
    );
    expect(said).toContain("is reconciled");
    const { transaction } = await h.call<Updated>(
      "update_transaction",
      update(row, { notes: "late show" }),
    );
    expect(transaction).toEqual({ ...row, notes: "late show" });
  });

  it.each<[string, string, string, Args, RegExp]>([
    [
      "a transfer",
      "2026-11-05",
      "Checking",
      { notes: "x" },
      /transfer between/,
    ],
    [
      "one in a closed account",
      "2026-10-02",
      "Old Account",
      { notes: "x" },
      /account is closed/,
    ],
    [
      "a starting balance",
      "2026-10-01",
      "Checking",
      { amount: "1", direction: "in" },
      /starting balance/,
    ],
    [
      "a move to a closed account",
      "2026-11-04",
      "Checking",
      { account: "Old Account" },
      /closed/,
    ],
    [
      "a move off budget with a category",
      "2026-11-04",
      "Checking",
      { account: "House" },
      /Clear its category/,
    ],
    [
      "one made half a transfer",
      "2026-11-04",
      "Checking",
      { payee: "Savings" },
      /is a transfer/,
    ],
    [
      "a new payee that exists",
      "2026-11-04",
      "Checking",
      { newPayee: "LANDLORD" },
      /already has that name/,
    ],
    [
      "a mistyped year",
      "2026-11-04",
      "Checking",
      { date: "0206-11-04" },
      /check the year/,
    ],
    ["nothing to change", "2026-11-04", "Checking", {}, /Say what to change/],
  ])("refuses %s, and sends nothing", async (_, day, account, to, said) => {
    const row = await only(day, account);
    const answer = await leavingNoTrace(() =>
      h.refused("update_transaction", update(row, to)),
    );
    expect(answer).toMatch(said);
  });
});

describe("delete_transaction", () => {
  const removal = (row: Row, current: Args = {}) => ({
    transactionId: row.id,
    current: { ...currentOf(row), ...current },
  });

  it.each<[string, Args]>([
    ["account", { account: "Savings" }],
    ["day", { date: "2026-11-05" }],
    ["amount", { amountCents: -1801 }],
    ["payee", { payee: null }],
    ["category", { category: "Food" }],
    ["notes", { notes: "two seat" }],
  ])(
    "refuses one whose %s isn't what the call says, as an update does",
    async (_, current) => {
      const row = await only("2026-11-04");
      const said = await leavingNoTrace(async () => [
        await h.refused("delete_transaction", removal(row, current)),
        await h.refused("update_transaction", {
          ...removal(row, current),
          changes: { notes: "x" },
        }),
      ]);
      for (const text of said) expect(text).toContain("changed-since");
    },
  );

  it.each<[string, string, string, RegExp]>([
    ["a side of a transfer", "2026-11-05", "Savings", /transfer between/],
    ["a reconciled one", "2026-11-09", "Checking", /is reconciled/],
    ["a starting balance", "2026-10-01", "Savings", /starting balance/],
    ["one in a closed account", "2026-10-02", "Old Account", /is closed/],
  ])("refuses %s, and sends nothing", async (_, day, account, said) => {
    const row = await only(day, account);
    const answer = await leavingNoTrace(() =>
      h.refused("delete_transaction", removal(row)),
    );
    expect(answer).toMatch(said);
  });

  it("refuses a split, its whole and each part", async () => {
    const [part] = await on("2026-11-07");
    const row = part as Row;
    for (const transactionId of [row.id, row.split?.id]) {
      const answer = await leavingNoTrace(() =>
        h.refused("delete_transaction", { ...removal(row), transactionId }),
      );
      expect(answer).toContain("split");
    }
  });

  it("deletes that one alone, once, and its answer is enough to add it again", async () => {
    const day = "2026-11-04";
    const others = async () =>
      (await h.rows({ start: "2026-10-01", end: "2026-12-31", limit: 100 }))
        .filter((row) => row.date !== day)
        .map((row) => row.id)
        .sort();
    const row = await only(day);
    const rest = await others();
    const stored = await h.messages();
    const answer = await h.call<Deleted>("delete_transaction", removal(row));
    expect(answer).toMatchObject({ deleted: true, transaction: row });
    // One row's tombstone.
    expect(await h.messages()).toBe(stored + 1);
    expect(await on(day)).toEqual([]);
    expect(await others()).toEqual(rest);

    const again = await leavingNoTrace(() =>
      h.call<Deleted>("delete_transaction", removal(row)),
    );
    expect(again).toMatchObject({ deleted: false, transaction: null });
    const gone = await leavingNoTrace(() =>
      h.refused("update_transaction", {
        ...removal(row),
        changes: { notes: "x" },
      }),
    );
    expect(gone).toContain("not-found");

    const { transaction } = await h.call("create_transaction", {
      account: row.account,
      date: row.date,
      amount: "18",
      direction: "out",
      payee: row.payee,
      category: row.category,
      notes: row.notes,
      cleared: row.cleared,
      requestKey: "h-again-1",
    });
    expect(transaction).toEqual({ ...row, id: transaction.id });
  });

  it("refuses one nobody has", async () => {
    const row = await only("2026-11-04");
    const said = await leavingNoTrace(() =>
      h.refused("delete_transaction", {
        ...removal(row),
        transactionId: "00000000-0000-4000-8000-000000000000",
      }),
    );
    expect(said).toContain("not-found");
  });
});

describe("update_transactions_cleared", () => {
  interface Marked {
    readonly changedCount: number;
    readonly transactions: readonly Changed[];
  }
  const target = (row: Row, wrong: Args = {}) => ({
    transactionId: row.id,
    date: row.date,
    amountCents: row.amount.cents,
    ...wrong,
  });
  const mark = (cleared: boolean, ...transactions: Args[]) =>
    h.call<Marked>("update_transactions_cleared", { cleared, transactions });
  const refusal = (cleared: boolean, ...transactions: Args[]) =>
    leavingNoTrace(() =>
      h.refused("update_transactions_cleared", { cleared, transactions }),
    );

  const DAY = "2026-10-20";
  /** Three payments of the day, the first two uncleared. */
  let rows: readonly Row[];
  beforeAll(async () => {
    const made: Row[] = [];
    for (const [index, amount] of ["1", "2", "3"].entries()) {
      const { transaction } = await h.call("create_transaction", {
        account: "Checking",
        date: DAY,
        amount,
        direction: "out",
        payee: "Cinema",
        category: "Fun",
        cleared: index === 2,
        requestKey: `h-clear-${index}`,
      });
      made.push(transaction);
    }
    rows = made;
  });
  const states = async () => {
    const now = await on(DAY);
    return rows.map(({ id }) => now.find((row) => row.id === id)?.cleared);
  };

  it("marks those that aren't so, in one change, and a repeat sends nothing", async () => {
    const stored = await h.messages();
    const answer = await mark(true, ...rows.map((row) => target(row)));
    // One field of two rows, and nothing else.
    expect(await h.messages()).toBe(stored + 2);
    expect(answer.changedCount).toBe(2);
    expect(answer.transactions).toEqual(
      rows.map((row, index) => ({
        changed: index !== 2,
        transaction: { ...row, cleared: true },
      })),
    );
    expect(await on(DAY)).toEqual(
      expect.arrayContaining(answer.transactions.map((t) => t.transaction)),
    );
    const again = await leavingNoTrace(() =>
      mark(true, ...rows.map((row) => target(row))),
    );
    expect(again).toEqual({
      ...answer,
      changedCount: 0,
      transactions: answer.transactions.map((t) => ({ ...t, changed: false })),
    });
  });

  it("marks them uncleared", async () => {
    const [first, second] = rows as [Row, Row];
    const answer = await mark(false, target(first), target(second));
    expect(answer.changedCount).toBe(2);
    expect(await states()).toEqual([false, false, true]);
  });

  it("marks a split and its parts together, as Actual's app does", async () => {
    const parts = await on("2026-11-07");
    const id = parts[0]?.split?.id as string;
    const whole = { transactionId: id, date: "2026-11-07", amountCents: -3000 };
    for (const cleared of [false, true]) {
      const stored = await h.messages();
      const answer = await mark(cleared, whole);
      expect(answer).toMatchObject({
        changedCount: 1,
        transactions: [
          { changed: true, transaction: { id, cleared, category: null } },
        ],
      });
      expect(await h.messages()).toBe(stored + 3);
      expect(await on("2026-11-07")).toEqual(
        parts.map((part) => ({ ...part, cleared })),
      );
    }
  });

  /** A split as the call takes it, from a row of one of its parts alone. */
  const wholeOf = ({ date, split }: Row) => ({
    transactionId: split?.id,
    date,
    amountCents: split?.amount?.cents,
  });

  it("marks a split from the one part a search lists: a category's, or a page's", async () => {
    const day = { start: "2026-11-07", end: "2026-11-07" };
    const byCategory = await h.rows({ ...day, category: "Food" });
    const page = await h.call<SearchTransactionsOutput>("search_transactions", {
      ...day,
      limit: 1,
    });
    expect(page.nextOffset).not.toBeNull();
    for (const listed of [byCategory, page.transactions]) {
      expect(listed).toHaveLength(1);
      const [part] = listed as [Row];
      for (const cleared of [false, true]) {
        const { changedCount } = await mark(cleared, wholeOf(part));
        expect(changedCount).toBe(1);
      }
      // With the part's own amount: says what to give, and no amount.
      const said = await refusal(false, {
        ...wholeOf(part),
        amountCents: part.amount.cents,
      });
      expect(said).toMatch(/invalid-request.*\[0\]: a split.*`split.amount`/);
      expect(said).not.toMatch(/changed-since|1000|2000|3000/);
    }
  });

  it("marks a split whose parts don't add up, by the whole's amount", async () => {
    const day = "2026-10-23";
    const made = await h.call<Created>("create_transaction", {
      account: "Checking",
      date: day,
      amount: "12",
      direction: "out",
      splits: [
        { amount: "7", category: "Food" },
        { amount: "5", category: "Fun" },
      ],
      requestKey: "h-clear-uneven",
    });
    await inActual((library) =>
      library.send("transactions-batch-update", {
        updated: [{ id: made.transaction.id, amount: -1300 }],
        runTransfers: false,
      }),
    );
    const [part] = (await on(day)) as [Row];
    expect(part.split?.amount?.cents).toBe(-1300);
    const { transactions } = await mark(true, wholeOf(part));
    expect(transactions[0]).toMatchObject({
      changed: true,
      transaction: { amount: { cents: -1300 }, cleared: true },
    });
    const now = await on(day);
    expect(now.map((row) => row.cleared)).toEqual([true, true]);
  });

  it("marks one side of a transfer, and leaves the other", async () => {
    const [from, to] = [
      await only("2026-11-05"),
      await only("2026-11-05", "Savings"),
    ];
    const { transactions } = await mark(!from.cleared, target(from));
    const [marked] = transactions;
    expect(marked?.transaction).toEqual({ ...from, cleared: !from.cleared });
    expect(await only("2026-11-05", "Savings")).toEqual(to);
    // Still a transfer to Actual, which keeps the two sides' states apart.
    await inActual(() =>
      api.updateTransaction(to.id, { cleared: !to.cleared }),
    );
    expect(await only("2026-11-05")).toEqual(marked?.transaction);
  });

  it("marks a starting balance, as Actual's app does", async () => {
    const row = await only("2026-10-01");
    const { transactions } = await mark(!row.cleared, target(row));
    expect(transactions[0]?.transaction.cleared).toBe(!row.cleared);
    await mark(row.cleared, target(row));
    expect(await only("2026-10-01")).toEqual(row);
  });

  it("leaves a reconciled one that is cleared already, and marks the rest", async () => {
    const [first] = rows as [Row];
    const locked = await only("2026-11-09");
    const answer = await mark(true, target(locked), target(first));
    expect(answer.transactions.map(({ changed }) => changed)).toEqual([
      false,
      true,
    ]);
    expect(await only("2026-11-09")).toEqual(locked);
    await mark(false, target(first));
  });

  it("refuses all of them for one that can't be, and says which and why", async () => {
    const [first, second] = rows as [Row, Row];
    const [part] = (await on("2026-11-07")) as [Row];
    const gone = await h.call("create_transaction", {
      account: "Checking",
      date: "2026-10-22",
      amount: "4",
      direction: "out",
      requestKey: "h-clear-gone",
    });
    await h.call("delete_transaction", {
      transactionId: gone.transaction.id,
      current: currentOf(gone.transaction),
    });
    const nobody = "00000000-0000-4000-8000-000000000000";
    // To uncleared: these are cleared, so that each would be changed.
    await mark(true, target(first), target(second));
    const cases: [Args, RegExp][] = [
      [target(await only("2026-11-09")), /\[1\]: it is reconciled/],
      [target(part), /\[1\]: a part of a split/],
      [target(first, { transactionId: nobody }), /not-found.*\[1\]: no trans/],
      [target(gone.transaction), /\[1\]: it was deleted/],
      [target(await only("2026-10-02", "Old Account")), /\[1\]: its account/],
      [target(second, { amountCents: 200 }), /changed-since.*\[1\]: its day/],
      [target(second, { date: "2026-10-19" }), /changed-since.*\[1\]: its/],
      [target(first), /\[1\] has the id of an earlier/],
    ];
    for (const [wrong, said] of cases) {
      expect(await refusal(false, target(first), wrong)).toMatch(said);
    }
    expect(await states()).toEqual([true, true, true]);

    const all = await refusal(
      false,
      ...cases.slice(0, 4).map(([wrong]) => wrong),
      target(first),
    );
    for (const place of [0, 1, 2, 3]) expect(all).toContain(`[${place}]:`);
    expect(all).not.toContain("[4]");
  });

  it("marks as many as it takes in one call", async () => {
    const day = "2026-10-21";
    await inActual(() =>
      api.addTransactions(
        userH.accountIds.checking ?? "",
        Array.from({ length: 100 }, (_, index) => ({
          date: day,
          amount: -100 - index,
          cleared: false,
        })) as never,
      ),
    );
    const many = await h.rows({ start: day, end: day, limit: 100 });
    expect(many).toHaveLength(100);
    const stored = await h.messages();
    const answer = await mark(true, ...many.map((row) => target(row)));
    expect(answer.changedCount).toBe(100);
    expect(await h.messages()).toBe(stored + 100);
    expect(
      (await h.rows({ start: day, end: day, limit: 100, cleared: true }))
        .length,
    ).toBe(100);
  });
});

it("runs none of the person's rules when one would make a payee, and says so", async () => {
  await inActual(() =>
    api.createRule({
      stage: "pre",
      conditionsOp: "and",
      conditions: [{ field: "notes", op: "contains", value: "zzz" }],
      actions: [{ field: "payee_name", op: "set", value: "Made by a rule" }],
    } as never),
  );
  const args = {
    account: "Checking",
    date: "2026-12-15",
    amount: "3",
    direction: "out",
    notes: "zzz",
    requestKey: "h-rule-1",
  };
  const answer = await h.call<Created>("create_transaction", args);
  expect(answer).toMatchObject({
    schedule: null,
    scheduleNotChecked: true,
    rulesNotUsed: "may-make-payee",
  });
  // So does a repeat, as after an answer that was lost.
  const again = await leavingNoTrace(() =>
    h.call<Created>("create_transaction", args),
  );
  expect(again).toEqual({ ...answer, created: false });
  const { payees } = await h.call<{ payees: unknown[] }>("list_payees", {
    search: "Made by",
  });
  expect(payees).toEqual([]);
});

it("logged each change once, with what it replaced as ids alone", () => {
  const text = h.server.stderr();
  const writes = logLines(text).filter((line) => line.event === "write");
  const by = (tool: string) => writes.filter((line) => line.tool === tool);
  expect(by("create_transfer").length).toBe(5);
  for (const line of by("create_transfer")) {
    expect(line.ids).toHaveLength(2);
  }
  // Why a schedule wasn't looked for, as a code.
  expect(
    writes.flatMap(({ scheduleNotChecked: why }) => (why ? [why] : [])),
  ).toEqual(["split", "may-make-payee"]);
  // The other was made only to be deleted, with nothing in it.
  expect(by("delete_transaction")).toHaveLength(2);
  expect(by("delete_transaction").slice(0, 1)).toMatchObject([
    {
      outcome: "ok",
      before: {
        account: userH.accountIds.checking,
        payee: userH.payeeIds.Cinema,
        category: userH.categoryIds.fun,
      },
    },
  ]);
  const moved = by("update_transaction").filter(
    ({ before }) => (before as { account?: string } | undefined)?.account,
  );
  expect(moved).toMatchObject([
    { before: { account: userH.accountIds.checking } },
    { before: { account: userH.accountIds.savings } },
  ]);
  // The ids of those it changed, in one line, and nothing of what they are.
  const marked = by("update_transactions_cleared");
  expect(marked.map(({ ids }) => (ids as string[]).length)).toEqual([
    2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 100,
  ]);
  for (const line of marked) {
    expect(line).toMatchObject({ outcome: "ok" });
    expect(line).not.toHaveProperty("before");
    expect(line).not.toHaveProperty("cleared");
  }
  const said = loggedText(text);
  for (const word of [
    "Cinema",
    "Landlord",
    "two seats",
    "weekly",
    "Rent",
    "43.21",
    "4321",
    "1800",
  ]) {
    expect(said).not.toContain(word);
  }
  expect(leakedSecrets(text, [userH.apiKey])).toEqual([]);
  expect(h.server.stdoutProblems()).toEqual([]);
});
