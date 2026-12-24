// Adds a transaction, or a split with its parts.

import { ActualError } from "../errors.js";
import { rowsOfTransaction } from "../new-rows.js";
import { isRecord, isTextOrNull, MALFORMED } from "../plain-data.js";
import type {
  Created,
  NewPart,
  NewTransaction,
  ScheduleNotChecked,
} from "../types.js";
import {
  checkNewTransaction,
  checkRepeat,
  deletedKey,
} from "../write-rules.js";
import type { ChangeKind } from "./kind.js";
import { payeeOf } from "./stored.js";
import { idsOf, makesPayee } from "./touched.js";

function partOf(value: unknown): NewPart | null {
  if (!isRecord(value)) return null;
  const { id, amount, categoryId, notes } = value;
  return typeof id === "string" &&
    typeof amount === "number" &&
    typeof categoryId === "string" &&
    isTextOrNull(notes)
    ? { id, amount, categoryId, notes }
    : null;
}

/** All of the parts, or none: a split short of one would be another split. */
function partsOf(value: unknown): readonly NewPart[] | typeof MALFORMED {
  if (!Array.isArray(value)) return MALFORMED;
  const parts = value.map(partOf).filter((part) => part !== null);
  return parts.length === value.length ? parts : MALFORMED;
}

export const createTransaction: ChangeKind<NewTransaction, Created> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { id, accountId, date, amount, categoryId, notes, cleared } = value;
    const payee = payeeOf(value.payee);
    const parts = value.parts === undefined ? undefined : partsOf(value.parts);
    if (
      typeof id !== "string" ||
      typeof accountId !== "string" ||
      typeof date !== "string" ||
      typeof amount !== "number" ||
      typeof cleared !== "boolean" ||
      !isTextOrNull(categoryId) ||
      !isTextOrNull(notes) ||
      payee === MALFORMED ||
      parts === MALFORMED
    ) {
      return MALFORMED;
    }
    return {
      id,
      accountId,
      date,
      amount,
      payee,
      categoryId,
      notes,
      cleared,
      ...(parts === undefined ? {} : { parts }),
    };
  },

  idsAsked: (asked) => [asked.id],

  touched: (written, asked) =>
    written.changed
      ? {
          ids: idsOf(written, makesPayee(asked.payee)),
          scheduleNotChecked: written.scheduleNotChecked,
        }
      : null,

  async make(asked, copy) {
    const stored = await copy.transaction(asked.id);
    if (stored !== null) {
      const parts = await copy.parts(asked.id);
      checkRepeat(stored.transaction, asked, await copy.payees(), parts);
      return {
        transaction: stored.transaction,
        parts,
        changed: false,
        ...(await copy.linkOf(asked.id, async () =>
          rowsOfTransaction(asked, stored.transaction.payeeId),
        )),
      };
    }
    if (await copy.wasDeleted(asked.id)) throw deletedKey();
    checkNewTransaction(asked, await copy.budget());
    let scheduleNotChecked: ScheduleNotChecked | null = null;
    const written = await copy.change(asked.id, async (write) => {
      const payeeId = await write.payeeIdOf(asked.payee);
      scheduleNotChecked = await write.add(rowsOfTransaction(asked, payeeId));
    });
    const schedule = await copy.readBack(() => copy.scheduleOf(asked.id));
    const parts =
      asked.parts === undefined
        ? []
        : await copy.readBack(() => copy.parts(asked.id));
    if (parts.length !== (asked.parts?.length ?? 0)) {
      throw new ActualError("write-unconfirmed");
    }
    return { ...written, parts, schedule, scheduleNotChecked };
  },
};
