// The tools that change a budget, through MCP, against the real Actual:
// each change is read back from a fresh download, and each refusal leaves
// the server's copy as it was. User F's budget is this file's alone.

import { rm } from "node:fs/promises";
import * as api from "@actual-app/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { budgetId } from "../../src/principals/budget-names.js";
import type { SearchTransactionsOutput } from "../../src/tools/search-transactions.js";
import { today } from "../seed/apply.js";
import { USER_F_DUE } from "../seed/user-f.js";
import { context, tempRoot } from "./helpers.js";
import {
  envFor,
  leakedSecrets,
  loggedText,
  logLines,
  startServer,
} from "./mcp.js";
import { type Row, type Writer, writer } from "./writes.js";

const { userF, userA } = context();

let f: Writer;
beforeAll(async () => {
  f = await writer(userF);
});
afterAll(async () => {
  await f?.server.close();
});

const NEW = {
  account: "Checking",
  date: "2026-12-01",
  amount: "12.34",
  direction: "out",
};

async function only(filter: Record<string, unknown>): Promise<Row> {
  const rows = await f.rows(filter);
  expect(rows).toHaveLength(1);
  return rows[0] as Row;
}

/** Runs `use`, and checks that Actual's server got nothing from it. */
async function leavingNoTrace<T>(use: () => Promise<T>): Promise<T> {
  const before = await f.messages();
  const answer = await use();
  expect(await f.messages()).toBe(before);
  return answer;
}

/** As the person would in Actual's app, from this test's own process. */
async function deleteInActual(id: string): Promise<void> {
  const dataDir = await tempRoot();
  try {
    await api.init({
      serverURL: context().serverUrl,
      sessionToken: userF.apiKey,
      dataDir,
      verbose: false,
    });
    await api.downloadBudget(userF.syncId);
    await api.deleteTransaction(id);
    await api.shutdown();
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
}

describe("create_transaction", () => {
  it("adds what was asked, as asked, whatever the person's rule for that payee", async () => {
    const args = {
      ...NEW,
      payee: "corner market",
      category: "Food",
      notes: "two\nlines",
      requestKey: "f-create-1",
    };
    const answer = await f.call("create_transaction", args);
    expect(answer).toMatchObject({
      created: true,
      transaction: {
        date: "2026-12-01",
        amount: { cents: -1234 },
        account: "Checking",
        payee: "Corner Market",
        category: "Food",
        notes: "two\nlines",
        cleared: false,
      },
      leftOutOfRules: ["category"],
    });
    expect(answer).not.toHaveProperty("filledByRules");
    const row = await only({ start: "2026-12-01", end: "2026-12-01" });
    expect(row).toEqual(answer.transaction);

    // The same request again finds it, and sends nothing.
    const again = await leavingNoTrace(() =>
      f.call("create_transaction", args),
    );
    expect(again).toEqual({ ...answer, created: false });
  });

  it("makes a new payee, and only then; a repeat makes neither again", async () => {
    const args = {
      ...NEW,
      date: "2026-12-02",
      direction: "in",
      newPayee: "Book Shop",
      cleared: true,
      requestKey: "f-create-2",
    };
    const answer = await f.call("create_transaction", args);
    expect(answer.transaction).toMatchObject({
      amount: { cents: 1234 },
      payee: "Book Shop",
      category: null,
      cleared: true,
    });
    const again = await leavingNoTrace(() =>
      f.call("create_transaction", args),
    );
    expect(again).toEqual({ ...answer, created: false });
    const { payees } = await f.call<{ payees: { name: string }[] }>(
      "list_payees",
      { search: "Book Shop" },
    );
    expect(payees).toHaveLength(1);
  });

  it("adds to an off-budget account, without a category", async () => {
    const { transaction } = await f.call("create_transaction", {
      ...NEW,
      account: "House",
      requestKey: "f-create-3",
    });
    expect(transaction).toMatchObject({ account: "House", category: null });
  });

  it("adds one for two of the same request at once", async () => {
    const args = { ...NEW, date: "2026-12-03", requestKey: "f-create-4" };
    const answers = await Promise.all([
      f.call("create_transaction", args),
      f.call("create_transaction", args),
    ]);
    expect(answers.map(({ created }) => created).sort()).toEqual([false, true]);
    await only({ start: "2026-12-03", end: "2026-12-03" });
  });

  it("refuses a likely duplicate, until told that it is another", async () => {
    const args = {
      ...NEW,
      date: "2026-11-03",
      amount: "25",
      payee: "Corner Market",
    };
    const said = await leavingNoTrace(() =>
      f.refused("create_transaction", { ...args, requestKey: "f-create-5" }),
    );
    expect(said).toContain("possible-duplicate");
    await f.call("create_transaction", {
      ...args,
      allowDuplicate: true,
      requestKey: "f-create-5",
    });
    expect(
      await f.rows({ start: "2026-11-03", end: "2026-11-03" }),
    ).toHaveLength(2);
  });

  it("refuses the same request with only its notes or category changed", async () => {
    const same = {
      ...NEW,
      payee: "Corner Market",
      category: "Food",
      notes: "two\nlines",
      requestKey: "f-create-1",
    };
    for (const change of [{ notes: "other" }, { category: "Fun" }]) {
      const said = await leavingNoTrace(() =>
        f.refused("create_transaction", { ...same, ...change }),
      );
      expect(said).toContain("used for a different transaction");
    }
  });

  it("takes a split for one payment: its whole is a duplicate, a part isn't", async () => {
    const args = {
      ...NEW,
      date: "2026-11-07",
      payee: "Department Store",
    };
    const said = await leavingNoTrace(() =>
      f.refused("create_transaction", {
        ...args,
        amount: "30",
        requestKey: "f-split-1",
      }),
    );
    expect(said).toContain("possible-duplicate");
    // The id it gives leads to what search_transactions lists: the parts.
    const parts = (await f.rows({ start: args.date, end: args.date })).filter(
      ({ split }) => split !== undefined,
    );
    expect(parts).toHaveLength(2);
    for (const { split } of parts)
      expect(said).toContain(`the id ${split?.id}:`);
    const { created } = await f.call("create_transaction", {
      ...args,
      amount: "10",
      requestKey: "f-split-2",
    });
    expect(created).toBe(true);
  });

  it.each<[string, Record<string, unknown>, RegExp]>([
    ["an unknown account", { account: "Checkin" }, /not-found/],
    [
      "another person's account",
      { account: userA.accountIds.checking },
      /not-found/,
    ],
    [
      "another person's category",
      { category: userA.categoryIds.dining },
      /not-found/,
    ],
    ["a closed account", { account: "Old Account" }, /account is closed/],
    [
      "a category off budget",
      { account: "House", category: "Food" },
      /off budget/,
    ],
    ["half a transfer", { payee: "Savings" }, /is a transfer/],
    [
      "a new payee that exists",
      { newPayee: "CINEMA" },
      /already has that name/,
    ],
    ["a mistyped year", { date: "0206-12-01" }, /check the year/],
    [
      "a key used for something else",
      { requestKey: "f-create-1" },
      /used for a different transaction/,
    ],
    ["a day there isn't", { date: "2026-02-30" }, /doesn't exist/],
    ["an amount with a sign", { amount: "-5" }, /digits/],
    ["an argument it doesn't know", { reconciled: true }, /reconciled/],
  ])("refuses %s, and sends nothing", async (_, change, said) => {
    const answer = await leavingNoTrace(() =>
      f.refused("create_transaction", {
        ...NEW,
        date: "2026-12-04",
        requestKey: "f-refused-1",
        ...change,
      }),
    );
    expect(answer).toMatch(said);
  });
});

describe("update_transaction_category", () => {
  const change = (
    row: Row,
    category: string | null,
    currentCategory: string | null,
  ) => ({ transactionId: row.id, category, currentCategory });

  it("sets, replaces and clears a category, each undone by the reverse", async () => {
    const filter = { start: "2026-11-04", end: "2026-11-04" };
    const before = await only(filter);
    expect(before.category).toBeNull();
    const steps = [
      [null, "Fun"],
      ["Fun", "Food"],
      ["Food", null],
    ] as const;
    for (const [from, to] of steps) {
      const stored = await f.messages();
      const answer = await f.call(
        "update_transaction_category",
        change(before, to, from),
      );
      expect(answer.changed).toBe(true);
      expect(answer.previousCategory?.name ?? null).toBe(from);
      // One field of one row: no rule learned, nothing else touched.
      expect(await f.messages()).toBe(stored + 1);
      expect(answer.transaction).toEqual({ ...before, category: to });
      expect(await only(filter)).toEqual(answer.transaction);
    }
  });

  it("sends nothing when it is so already", async () => {
    const row = await only({
      start: "2026-12-01",
      end: "2026-12-01",
      account: "Checking",
    });
    const answer = await leavingNoTrace(() =>
      f.call("update_transaction_category", change(row, "Food", null)),
    );
    expect(answer.changed).toBe(false);
  });

  it("changes one part of a split, and leaves the rest", async () => {
    const filter = { start: "2026-11-07", end: "2026-11-07" };
    const before = await f.rows(filter);
    const snacks = before.find((row) => row.notes === "snacks") as Row;
    await f.call("update_transaction_category", change(snacks, "Home", "Food"));
    expect(await f.rows(filter)).toEqual(
      before.map((row) =>
        row.id === snacks.id ? { ...row, category: "Home" } : row,
      ),
    );
    const said = await leavingNoTrace(() =>
      f.refused("update_transaction_category", {
        transactionId: snacks.split?.id,
        category: "Food",
        currentCategory: null,
      }),
    );
    expect(said).toContain("a part's id");
  });

  it("sets one on a transfer out of the budget, and leaves its other side", async () => {
    const filter = { start: "2026-11-06", end: "2026-11-06" };
    const before = await f.rows(filter);
    const side = before.find((row) => row.account === "Checking") as Row;
    await f.call("update_transaction_category", change(side, "Home", null));
    expect(await f.rows(filter)).toEqual(
      before.map((row) =>
        row.id === side.id ? { ...row, category: "Home" } : row,
      ),
    );
  });

  it.each<[string, Record<string, unknown>, string, string | null, RegExp]>([
    [
      "a transfer within the budget",
      { start: "2026-11-05", end: "2026-11-05", account: "Checking" },
      "Food",
      null,
      /transfer between/,
    ],
    [
      "one off budget",
      { start: "2026-11-08", end: "2026-11-08" },
      "Food",
      null,
      /off budget/,
    ],
    [
      "one that has another category",
      { start: "2026-12-01", end: "2026-12-01", account: "Checking" },
      "Home",
      "Fun",
      /changed-since/,
    ],
    [
      "one that has a category nobody mentioned",
      { start: "2026-12-01", end: "2026-12-01", account: "Checking" },
      "Home",
      null,
      /changed-since/,
    ],
    [
      "a category there isn't",
      { start: "2026-12-01", end: "2026-12-01", account: "Checking" },
      "Yachts",
      "Food",
      /not-found/,
    ],
  ])("refuses %s, and sends nothing", async (_, filter, to, from, said) => {
    const row = await only(filter);
    const answer = await leavingNoTrace(() =>
      f.refused("update_transaction_category", change(row, to, from)),
    );
    expect(answer).toMatch(said);
  });

  it("refuses another person's transaction, and one nobody has", async () => {
    const a = await startServer(envFor(userA));
    const result = await a.client.callTool({
      name: "search_transactions",
      arguments: { limit: 1 },
    });
    await a.close();
    const theirs = (result.structuredContent as SearchTransactionsOutput)
      .transactions[0]?.id;
    expect(theirs).toMatch(/^[0-9a-f-]{36}$/);
    for (const transactionId of [
      theirs,
      "00000000-0000-4000-8000-000000000000",
    ]) {
      const answer = await leavingNoTrace(() =>
        f.refused("update_transaction_category", {
          transactionId,
          category: "Food",
          currentCategory: null,
        }),
      );
      expect(answer).toContain("not-found");
    }
  });
});

it("never posted the schedule due today, which a sync would", async () => {
  // Before the next test, whose plain use of the library does post it.
  const rows = await f.rows({ start: today(), end: today() });
  expect(rows.filter((row) => row.amount.cents === USER_F_DUE)).toEqual([]);
});

it("doesn't bring back a transaction deleted since, for the same request", async () => {
  const args = { ...NEW, date: "2026-12-05", requestKey: "f-deleted-1" };
  const { transaction } = await f.call("create_transaction", args);
  await deleteInActual(transaction.id);
  const said = await leavingNoTrace(() =>
    f.refused("create_transaction", args),
  );
  expect(said).toContain("was deleted since");
  expect(await f.rows({ start: "2026-12-05", end: "2026-12-05" })).toEqual([]);
});

it("logged each change once, with its ids, and nothing of what was asked", async () => {
  const text = f.server.stderr();
  const writes = logLines(text).filter((line) => line.event === "write");
  // One line for each that was added or changed: none for a repeat, nor
  // for a refusal.
  const count = (tool: string) =>
    writes.filter((line) => line.tool === tool).length;
  expect(count("create_transaction")).toBe(7);
  expect(count("update_transaction_category")).toBe(5);
  for (const line of writes) {
    expect(line).toMatchObject({
      outcome: "ok",
      principal: "default",
      budget: budgetId(userF.syncId),
    });
    expect(Object.keys(line).sort()).toEqual(
      [
        "budget",
        "event",
        "ids",
        "level",
        "outcome",
        "principal",
        "time",
        "tool",
      ].sort(),
    );
  }
  const made = await only({
    start: "2026-12-01",
    end: "2026-12-01",
    account: "Checking",
  });
  expect(writes[0]?.ids).toEqual([made.id]);
  const said = loggedText(text);
  for (const word of [
    "Corner",
    "Book Shop",
    "Food",
    "12.34",
    "1234",
    "lines",
  ]) {
    expect(said).not.toContain(word);
  }
  expect(leakedSecrets(text, [userF.apiKey])).toEqual([]);
  expect(f.server.stdoutProblems()).toEqual([]);
});
