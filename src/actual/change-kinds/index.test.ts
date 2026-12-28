import { describe, expect, it } from "vitest";
import { row } from "../../testing/rows.js";
import { MALFORMED } from "../plain-data.js";
import { changeKind, changesThrough, isChangeMethod } from "./index.js";

describe("the list of changes", () => {
  it("gives each change its method, which says which one it is", async () => {
    const ran: unknown[] = [];
    const changes = changesThrough((method, asked) => {
      ran.push([method, asked]);
      return Promise.reject(new Error("made nothing"));
    });
    const asked = { transactionId: "t", from: null, to: "food" };
    await expect(changes.setCategory(asked)).rejects.toThrow("made nothing");
    expect(ran).toEqual([["setCategory", asked]]);
    expect(Object.keys(changes).every(isChangeMethod)).toBe(true);
  });

  it.each(["toString", "constructor", "accounts", "close", undefined])(
    "has no change named %s",
    (name) => {
      expect(isChangeMethod(name)).toBe(false);
    },
  );
});

describe("a new transaction from another process", () => {
  const { parse } = changeKind("createTransaction");
  const asked = {
    id: "t",
    accountId: "a",
    date: "2026-12-01",
    amount: -5,
    payee: null,
    categoryId: null,
    notes: null,
    cleared: false,
  };

  it("is filled in by the rules only when it says so", () => {
    expect(parse(asked)).toEqual(asked);
    const filled = { ...asked, fillFromRules: true };
    expect(parse(filled)).toEqual(filled);
    for (const fillFromRules of [false, "yes", null, 1]) {
      expect(parse({ ...asked, fillFromRules })).toBe(MALFORMED);
    }
  });
});

describe("what a change touched", () => {
  const was = row({ id: "t", accountId: "a", payeeId: "p", categoryId: "c" });

  it("is what an update replaced, and the payee it made", () => {
    const asked = {
      transactionId: "t",
      current: was,
      to: { payee: { newName: "New" } },
    };
    const transaction = { ...was, payeeId: "made" };
    const touched = changeKind("updateTransaction").touched(
      { transaction, previous: was, changed: true },
      asked,
    );
    expect(touched).toEqual({ ids: ["t", "made"], before: { payee: "p" } });
  });

  it("is all a deleted one had, and nothing for a repeat", () => {
    const { touched } = changeKind("deleteTransaction");
    const asked = { transactionId: "t", current: was };
    expect(touched({ previous: was }, asked)).toEqual({
      ids: ["t"],
      before: { account: "a", payee: "p", category: "c" },
    });
    expect(touched({ previous: null }, asked)).toBeNull();
  });
});
