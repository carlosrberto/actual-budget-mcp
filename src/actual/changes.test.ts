// The changes over a fake library and a fake copy: exactly what is asked
// of the library, and what a failure is called before and after the
// change was sent. That the library does it is tested end to end
// (test/e2e/writes-user-f.test.ts).

import type * as api from "@actual-app/api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNTS, GROUPS, PAYEES } from "../testing/budget.js";
import { row } from "../testing/rows.js";
import { createChanges } from "./changes.js";
import { ActualError } from "./errors.js";
import type { NewTransaction } from "./types.js";
import type { StoredRow } from "./write-rules.js";

type Library = Awaited<ReturnType<typeof api.init>>;

const { readTransaction } = vi.hoisted(() => ({ readTransaction: vi.fn() }));
vi.mock("./transactions.js", () => ({ readTransaction }));
vi.mock("./categories.js", () => ({
  readCategoryGroups: async () => GROUPS,
  readPayees: async () => PAYEES,
}));
vi.mock("@actual-app/api", () => {
  const query = {
    filter: () => query,
    withDead: () => query,
    select: () => query,
    options: () => query,
  };
  return {
    q: () => query,
    aqlQuery: async () => ({ data: [] }),
    getAccounts: async () =>
      ACCOUNTS.map(({ id, offBudget, closed }) => ({
        id,
        offbudget: offBudget,
        closed,
      })),
  };
});

const ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const NEW: NewTransaction = {
  id: ID,
  accountId: "checking",
  date: "2026-12-01",
  amount: -1250,
  payee: { id: "p1" },
  categoryId: "food",
  notes: "bread",
  cleared: true,
};

const stored = (change = {}): StoredRow => ({
  transaction: row({ id: ID, ...change }),
  isSplit: false,
});

function setup(deliver: () => Promise<void> = async () => undefined) {
  const sent: unknown[] = [];
  const library = {
    send: async (name: string, args: unknown) => {
      sent.push([name, args]);
      return name === "payee-create" ? "made-payee" : undefined;
    },
  } as unknown as Library;
  return { changes: createChanges(library, deliver), sent };
}

/** What each read of the transaction finds, in order. */
function finding(...rows: (StoredRow | null | Error)[]) {
  readTransaction.mockReset();
  for (const found of rows) {
    if (found instanceof Error) readTransaction.mockRejectedValueOnce(found);
    else readTransaction.mockResolvedValueOnce(found);
  }
}

beforeEach(() => finding());

describe("what is asked of Actual's library", () => {
  // Whole messages: `learnCategories` would make rules, and `runTransfers`
  // (on unless said) would touch other rows.
  it("adds the row as given, and nothing else", async () => {
    finding(null, stored());
    const { changes, sent } = setup();
    await changes.createTransaction(NEW);
    expect(sent).toEqual([
      [
        "transactions-batch-update",
        {
          added: [
            {
              id: ID,
              account: "checking",
              date: "2026-12-01",
              amount: -1250,
              cleared: true,
              payee: "p1",
              category: "food",
              notes: "bread",
            },
          ],
          runTransfers: false,
        },
      ],
    ]);
  });

  it("makes a new payee first, and leaves out what wasn't given", async () => {
    finding(null, stored());
    const { changes, sent } = setup();
    await changes.createTransaction({
      ...NEW,
      payee: { newName: "Book Shop" },
      categoryId: null,
      notes: null,
    });
    expect(sent).toEqual([
      ["payee-create", { name: "Book Shop" }],
      [
        "transactions-batch-update",
        {
          added: [
            {
              id: ID,
              account: "checking",
              date: "2026-12-01",
              amount: -1250,
              cleared: true,
              payee: "made-payee",
            },
          ],
          runTransfers: false,
        },
      ],
    ]);
  });

  it("changes the category alone", async () => {
    finding(stored(), stored({ categoryId: "food" }));
    const { changes, sent } = setup();
    await changes.setCategory({ transactionId: ID, from: null, to: "food" });
    expect(sent).toEqual([
      [
        "transactions-batch-update",
        { updated: [{ id: ID, category: "food" }], runTransfers: false },
      ],
    ]);
  });
});

describe("a request key used before", () => {
  it("answers a repeat with the first one, and refuses anything else", async () => {
    const { changes, sent } = setup();
    const first = stored({
      accountId: NEW.accountId,
      date: NEW.date,
      amount: NEW.amount,
      payeeId: "p1",
      categoryId: NEW.categoryId,
      notes: NEW.notes,
      cleared: NEW.cleared,
    });
    finding(first, first);
    expect(await changes.createTransaction(NEW)).toEqual({
      transaction: first.transaction,
      changed: false,
    });
    await expect(
      changes.createTransaction({ ...NEW, notes: "milk" }),
    ).rejects.toThrow(/used for a different transaction/);
    expect(sent).toEqual([]);
  });
});

describe("a failure once the change was sent", () => {
  const ASKED = { transactionId: ID, from: null, to: "food" };

  it.each<[string, StoredRow | null | Error]>([
    ["the read-back fails", new ActualError("actual-error")],
    ["the read-back throws anything", new Error("https://secret.example.test")],
    ["the row is gone", null],
  ])("is write-unconfirmed when %s", async (_, readBack) => {
    for (const change of ["create", "category"]) {
      const { changes } = setup();
      finding(change === "create" ? null : stored(), readBack);
      const thrown = await (change === "create"
        ? changes.createTransaction(NEW)
        : changes.setCategory(ASKED)
      ).catch((error) => error);
      expect(thrown).toMatchObject({ code: "write-unconfirmed" });
      expect(thrown.message).not.toContain("secret");
    }
  });

  it("is write-unconfirmed when sending fails in any way", async () => {
    finding(stored());
    const { changes } = setup(() => Promise.reject(new Error("no session")));
    await expect(changes.setCategory(ASKED)).rejects.toMatchObject({
      code: "write-unconfirmed",
    });
  });

  it("is what the sending says, when it knows that nothing was sent", async () => {
    finding(stored());
    const { changes } = setup(() =>
      Promise.reject(new ActualError("actual-error")),
    );
    await expect(changes.setCategory(ASKED)).rejects.toMatchObject({
      code: "actual-error",
    });
  });

  it("is a plain failure when it came before: nothing was sent", async () => {
    finding(stored());
    let delivered = false;
    const changes = createChanges(
      {
        send: () => Promise.reject(new Error("broken")),
      } as unknown as Library,
      async () => {
        delivered = true;
      },
    );
    await expect(changes.setCategory(ASKED)).rejects.toMatchObject({
      code: "actual-error",
    });
    expect(delivered).toBe(false);
  });
});
