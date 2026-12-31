// Merging payees over a fake copy: what is written, what stops it before it is
// sent, and what a repeat finds (decision 0053).

import { describe, expect, it } from "vitest";
import { PAYEES } from "../../testing/budget.js";
import { RULE } from "../../testing/change-tool.js";
import { ActualError } from "../errors.js";
import { MALFORMED } from "../plain-data.js";
import type { KnownRule } from "../rules.js";
import type { ChangeCopy, ChangeWriter } from "./kind.js";
import { mergePayees } from "./merge-payees.js";

const ASKED = { keepId: "p2", mergeIds: ["p1"], transactionCount: 3 };

/** `merges` is whether Actual does as asked, or nothing, in silence. */
function copyOf({ merges = true, undone = false } = {}) {
  let payees = [...PAYEES];
  const counts = new Map([
    ["p1", 3],
    ["p2", 1],
  ]);
  let sent = 0;
  const rule: KnownRule = {
    rule: RULE,
    stored: {
      id: RULE.id,
      stage: null,
      conditionsOp: "and",
      conditions: [{ field: "payee", op: "is", value: "p1" }],
      actions: [],
    },
  };
  const write: Partial<ChangeWriter> = {
    mergePayees: async (keepId, mergeIds) => {
      if (!merges) return;
      payees = payees.filter(({ id }) => !mergeIds.includes(id));
      for (const id of mergeIds) {
        counts.set(keepId, (counts.get(keepId) ?? 0) + (counts.get(id) ?? 0));
        counts.set(id, 0);
      }
    },
  };
  const copy: Partial<ChangeCopy> = {
    payees: async () => payees,
    deletedPayees: async () =>
      PAYEES.filter(({ id }) => !payees.some((payee) => payee.id === id)),
    payeeUse: async (ids) =>
      ids.map((id) => ({
        id,
        transactions: counts.get(id) ?? 0,
        splits: 0,
        favorite: false,
        learnsCategories: true,
        locations: 0,
      })),
    rules: async () => [rule],
    commit: async (make) => {
      await make(write as ChangeWriter);
      sent += 1;
      if (undone) payees = [...PAYEES];
    },
    readBack: (read) =>
      read().catch(() => {
        throw new ActualError("write-unconfirmed");
      }),
  };
  return { copy: copy as ChangeCopy, sent: () => sent };
}

describe("merging payees", () => {
  it("answers what moved, and does nothing when repeated", async () => {
    const { copy, sent } = copyOf();
    const done = await mergePayees.make(ASKED, copy);
    expect(done).toMatchObject({
      changed: true,
      kept: { id: "p2", transactions: 4 },
      merged: [{ id: "p1", transactions: 3 }],
      rules: 1,
      schedules: 0,
    });
    expect(mergePayees.touched(done, ASKED)).toEqual({ ids: ["p2", "p1"] });
    const again = await mergePayees.make(ASKED, copy);
    expect(again).toMatchObject({ changed: false, merged: [] });
    expect(mergePayees.touched(again, ASKED)).toBeNull();
    expect(sent()).toBe(1);
  });

  it("sends nothing when Actual did nothing, in silence", async () => {
    const { copy, sent } = copyOf({ merges: false });
    await expect(mergePayees.make(ASKED, copy)).rejects.toMatchObject({
      code: "actual-error",
    });
    expect(sent()).toBe(0);
  });

  it("is unconfirmed when they are there again afterwards", async () => {
    const { copy } = copyOf({ undone: true });
    await expect(mergePayees.make(ASKED, copy)).rejects.toMatchObject({
      code: "write-unconfirmed",
    });
  });

  it("takes only what was asked in its shape", () => {
    expect(mergePayees.parse({ ...ASKED, more: 1 })).toEqual(ASKED);
    for (const wrong of [
      null,
      { ...ASKED, keepId: 1 },
      { ...ASKED, mergeIds: "p1" },
      { ...ASKED, mergeIds: [1] },
      { ...ASKED, transactionCount: "3" },
    ]) {
      expect(mergePayees.parse(wrong)).toBe(MALFORMED);
    }
  });
});
