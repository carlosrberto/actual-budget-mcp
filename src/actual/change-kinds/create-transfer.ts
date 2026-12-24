// Moves money between two accounts: adds two transactions, linked.

import { ActualError } from "../errors.js";
import { rowsOfTransfer } from "../new-rows.js";
import { isRecord, isTextOrNull, MALFORMED } from "../plain-data.js";
import { checkNewTransfer, checkTransferRepeat } from "../transfer-rules.js";
import type { NewTransfer, ScheduleNotChecked, Transferred } from "../types.js";
import { deletedKey, usedKey } from "../write-rules.js";
import type { ChangeCopy, ChangeKind } from "./kind.js";

async function sidesOf({ fromId, toId }: NewTransfer, copy: ChangeCopy) {
  return [
    await copy.transaction(fromId),
    await copy.transaction(toId),
  ] as const;
}

export const createTransfer: ChangeKind<NewTransfer, Transferred> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { fromId, toId, fromAccountId, toAccountId, date, amount } = value;
    const { categoryId, notes, cleared } = value;
    return typeof fromId === "string" &&
      typeof toId === "string" &&
      typeof fromAccountId === "string" &&
      typeof toAccountId === "string" &&
      typeof date === "string" &&
      typeof amount === "number" &&
      typeof cleared === "boolean" &&
      isTextOrNull(categoryId) &&
      isTextOrNull(notes)
      ? {
          fromId,
          toId,
          fromAccountId,
          toAccountId,
          date,
          amount,
          categoryId,
          notes,
          cleared,
        }
      : MALFORMED;
  },

  idsAsked: (asked) => [asked.fromId, asked.toId],

  touched: (made) =>
    made.changed
      ? {
          ids: [made.from.id, made.to.id],
          scheduleNotChecked: made.scheduleNotChecked,
        }
      : null,

  async make(asked, copy) {
    const [from, to] = await sidesOf(asked, copy);
    if (from !== null && to !== null) {
      checkTransferRepeat(from.transaction, to.transaction, asked);
      return {
        from: from.transaction,
        to: to.transaction,
        changed: false,
        ...(await copy.linkOf(asked.fromId, async () =>
          rowsOfTransfer(asked, await copy.budget()),
        )),
      };
    }
    if (
      (await copy.wasDeleted(asked.fromId)) ||
      (await copy.wasDeleted(asked.toId))
    ) {
      throw deletedKey();
    }
    // One side alone, and the other never there: not what a request makes.
    if (from !== null || to !== null) throw usedKey();
    const budget = await copy.budget();
    checkNewTransfer(asked, budget);
    let scheduleNotChecked: ScheduleNotChecked | null = null;
    await copy.commit(async (write) => {
      scheduleNotChecked = await write.add(rowsOfTransfer(asked, budget));
    });
    const [left, entered] = await copy.readBack(() => sidesOf(asked, copy));
    if (left === null || entered === null) {
      throw new ActualError("write-unconfirmed");
    }
    return {
      from: left.transaction,
      to: entered.transaction,
      changed: true,
      schedule: await copy.readBack(() => copy.scheduleOf(asked.fromId)),
      scheduleNotChecked,
    };
  },
};
