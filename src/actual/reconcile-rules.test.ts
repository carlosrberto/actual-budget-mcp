// What reconciling counts, locks and refuses, over plain rows.

import { describe, expect, it } from "vitest";
import { USD } from "../testing/budget.js";
import { ActualError } from "./errors.js";
import { budgetFormatFromPrefs } from "./format.js";
import {
  type AccountRows,
  checkReconcile,
  instantOf,
  MAX_RECONCILE_REASON,
  type MarkedRow,
  rowsToLock,
  standingOf,
} from "./reconcile-rules.js";

const row = (id: string, change: Partial<MarkedRow> = {}): MarkedRow => ({
  id,
  accountId: "a",
  date: "2026-10-10",
  amount: -100,
  parentId: null,
  cleared: true,
  reconciled: false,
  ...change,
});
const LAST = "2026-12-01T00:00:00.000Z";
const ROWS: AccountRows = {
  wholes: [
    row("plain"),
    row("split", { amount: -500 }),
    row("locked", { amount: -30, reconciled: true }),
    row("open", { amount: -7, cleared: false }),
    row("openSplit", { amount: -9, cleared: false }),
  ],
  lastReconciled: LAST,
};
const PARTS: readonly MarkedRow[] = [
  // They don't add up to the whole: its own amount is what counts.
  row("p1", { parentId: "split", amount: -200 }),
  row("p2", { parentId: "split", amount: -200 }),
  // Marked otherwise than their whole, as nothing stops them being.
  row("q1", { parentId: "openSplit" }),
  row("other", { parentId: "elsewhere", accountId: "b" }),
];
const BUDGET = {
  accounts: [
    { id: "a", offBudget: false, closed: false },
    { id: "off", offBudget: true, closed: false },
    { id: "closed", offBudget: false, closed: true },
  ],
  categoryIds: new Set<string>(),
  payees: [],
};
const ASKED = { accountId: "a", bankBalance: -630, toLockCount: 2 };

const check = (change = {}, rows = ROWS, format = USD) =>
  checkReconcile({ ...ASKED, ...change }, rows, BUDGET, format);
function refusal(change = {}, rows = ROWS, format = USD): ActualError {
  try {
    check(change, rows, format);
  } catch (thrown) {
    if (thrown instanceof ActualError) return thrown;
    throw thrown;
  }
  throw new Error("not refused");
}

it("counts a split as one, by its own amount, and never its parts", () => {
  expect(standingOf(ROWS)).toEqual({
    clearedBalance: -630,
    unclearedBalance: -16,
    toLockCount: 2,
    lastReconciled: LAST,
  });
  expect(standingOf({ wholes: [], lastReconciled: null })).toEqual({
    clearedBalance: 0,
    unclearedBalance: 0,
    toLockCount: 0,
    lastReconciled: null,
  });
});

describe("what is locked", () => {
  const lock = (parts = PARTS, rows = ROWS, account = "a") =>
    rowsToLock(account, rows, parts, USD);

  it("is what is cleared and not locked, with a split's parts, and no other row", () => {
    expect(lock()).toEqual(
      ["plain", "split", "p1", "p2"].map((id) => ({ id, reconciled: true })),
    );
  });

  it("gives a part its whole's state, and leaves one that has it", () => {
    const parts = [
      row("p1", { parentId: "split", cleared: false }),
      row("p2", { parentId: "split", reconciled: true }),
    ];
    expect(lock(parts).slice(2)).toEqual([
      { id: "p1", reconciled: true, cleared: true },
    ]);
  });

  it("is never a row of another account", () => {
    const parts = [row("p1", { parentId: "split", accountId: "b" })];
    // Named by what finds it in Actual, and by its id for the client.
    expect(() => lock(parts)).toThrow(
      "The split of 2026-10-10 for -$5.00 (id split) has a part stored in another account.",
    );
    // Nor a transaction by itself, should a query ever return one.
    expect(() => lock([], ROWS, "b")).toThrow(/another account's rows/);
  });

  it("names a split without an id too long to be one, so that its reason crosses", () => {
    const id = "x".repeat(5000);
    const rows = { ...ROWS, wholes: [row(id)] };
    const refused = () =>
      lock([row("p1", { parentId: id, accountId: "b" })], rows);
    expect(refused).toThrow(/for -\$1\.00 has a part/);
    try {
      refused();
    } catch (thrown) {
      const { reason = "" } = thrown as ActualError;
      expect(reason.length).toBeLessThanOrEqual(MAX_RECONCILE_REASON);
    }
  });

  it("leaves a part of a split that is locked already, as nothing is to lock", () => {
    const parts = [row("p1", { parentId: "locked" })];
    expect(lock(parts).map(({ id }) => id)).toEqual(["plain", "split"]);
  });

  it("is no more than one request to Actual takes", () => {
    const many = (count: number) => ({
      ...ROWS,
      wholes: Array.from({ length: count }, (_, i) =>
        row(String(i).padStart(36, "0")),
      ),
    });
    // 166 bytes each, of 4,000,000.
    expect(lock([], many(24_096))).toHaveLength(24_096);
    expect(() => lock([], many(24_097))).toThrow(/too many/);
  });
});

describe("whether it is reconciled", () => {
  it("is when the balance and the number are so", () => {
    expect(check()).toBe("reconcile");
    const done = { ...ROWS, wholes: ROWS.wholes.slice(2) };
    expect(check({ bankBalance: -30, toLockCount: 0 }, done)).toBe("reconcile");
  });

  it("isn't when the balances differ, and says by how much, and what is there", () => {
    const refused = refusal({ bankBalance: -500 });
    expect(refused.code).toBe("balances-differ");
    expect(refused.message).toContain("nothing was locked");
    expect(refused.message).toContain(
      "The bank's balance is -$5.00 (-500 cents) and the cleared balance -$6.30 (-630 cents): the difference is $1.30 (130 cents).",
    );
    expect(refused.message).toContain("to lock: 2, and the call says 2");
    expect(refused.message).toContain(LAST);
    expect(refused.message).not.toContain("opposite");
  });

  it("says when only the sign differs", () => {
    expect(refusal({ bankBalance: 630 }).message).toContain("opposite sign");
  });

  it.each([1, 3, 0])("isn't for %i when 2 are to be locked", (toLockCount) => {
    const refused = refusal({ toLockCount });
    expect(refused.code).toBe("changed-since");
    expect(refused.message).toContain(
      `to lock: 2, and the call says ${toLockCount}`,
    );
  });

  describe("again, with none left to lock", () => {
    const lockedRows = (
      lastReconciled: string | null,
      locked = 2,
    ): AccountRows => ({
      wholes: Array.from({ length: locked }, (_, i) =>
        row(`${i}`, { amount: -315, reconciled: true }),
      ),
      lastReconciled,
    });

    it("is done, when a first call may have landed", () => {
      expect(check({}, lockedRows(LAST))).toBe("done");
    });

    it("isn't when no call can have: no date, or fewer locked than asked", () => {
      expect(refusal({}, lockedRows(null)).code).toBe("changed-since");
      expect(refusal({ toLockCount: 3 }, lockedRows(LAST)).code).toBe(
        "changed-since",
      );
    });

    it("isn't when the balance is another by now, and says when it was", () => {
      const refused = refusal({ bankBalance: -600 }, lockedRows(LAST));
      expect(refused.code).toBe("balances-differ");
      expect(refused.message).toContain(`last reconciled at ${LAST}`);
    });
  });

  it("isn't for an account closed or unknown, or for numbers that aren't", () => {
    expect(refusal({ accountId: "closed" }).message).toContain("closed");
    expect(refusal({ accountId: "x" }).code).toBe("not-found");
    expect(check({ accountId: "off" })).toBe("reconcile");
    for (const change of [
      { bankBalance: 0.5 },
      { bankBalance: Number.NaN },
      { toLockCount: -1 },
      { toLockCount: 1.5 },
    ]) {
      expect(refusal(change).code).toBe("invalid-request");
    }
  });

  it("gives a reason that crosses from the worker, at its longest", () => {
    const big = 999_999_999_999;
    const rows = { ...ROWS, wholes: [row("x", { amount: -big })] };
    const format = budgetFormatFromPrefs({ defaultCurrencyCode: "AED" });
    const { reason } = refusal(
      { bankBalance: big, toLockCount: Number.MAX_SAFE_INTEGER },
      rows,
      format,
    );
    expect(reason?.length).toBeGreaterThan(300);
    expect(reason?.length).toBeLessThanOrEqual(MAX_RECONCILE_REASON);
  });
});

it("reads the instant as Actual stores it, and nothing else", () => {
  expect(instantOf("1764547200000")).toBe("2025-12-01T00:00:00.000Z");
  for (const stored of [null, undefined, "", "yesterday", 5, "-1"]) {
    expect(instantOf(stored)).toBeNull();
  }
});
