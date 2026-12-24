import { describe, expect, it } from "vitest";
import { row } from "../../testing/rows.js";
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
