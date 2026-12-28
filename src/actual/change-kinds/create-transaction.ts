// Adds a transaction, or a split with its parts, filled in by the person's
// rules if asked (rule-fill.ts).

import { ActualError } from "../errors.js";
import { type NewRow, payingRows, rowsOfTransaction } from "../new-rows.js";
import { isRecord, isTextOrNull, MALFORMED } from "../plain-data.js";
import { fillFromRules, reportOfRepeat } from "../rule-fill.js";
import type {
  Created,
  NewPart,
  NewTransaction,
  RulesReport,
  ScheduleNotChecked,
} from "../types.js";
import {
  checkNewTransaction,
  checkRepeat,
  deletedKey,
  type StoredRow,
} from "../write-rules.js";
import type { ChangeCopy, ChangeKind } from "./kind.js";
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

/** The row the rules are run over: of a split, the whole as a plain one. */
export function ruledRow(
  asked: NewTransaction,
  payeeId: string | null,
): NewRow {
  const [row] = payingRows(rowsOfTransaction(asked, payeeId));
  if (row === undefined) throw new ActualError("actual-error");
  return row;
}

/**
 * What a repeat says of the schedule and the rules: as the first answer did,
 * which may have been lost, unless anything changed since.
 */
export async function repeated(
  asked: NewTransaction,
  { transaction }: StoredRow,
  copy: ChangeCopy,
): Promise<Pick<Created, "schedule" | "scheduleNotChecked" | "rules">> {
  const { payeeId } = transaction;
  if (asked.fillFromRules === undefined) {
    return copy.linkOf(asked.id, async () => rowsOfTransaction(asked, payeeId));
  }
  const schedule = await copy.scheduleOf(asked.id);
  const row = ruledRow(asked, payeeId);
  const { outcome, found } = await copy.askRulesAgain(row);
  const filling = fillFromRules(asked, row, outcome, await copy.budget());
  return {
    schedule,
    scheduleNotChecked: schedule === null ? found.notChecked : null,
    rules: reportOfRepeat(filling, transaction),
  };
}

/** A transaction as it came from another process, checked. */
export function newTransactionOf(
  value: unknown,
): NewTransaction | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const { id, accountId, date, amount, categoryId, notes, cleared } = value;
  const payee = payeeOf(value.payee);
  const { fillFromRules: fill } = value;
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
    parts === MALFORMED ||
    (fill !== undefined && fill !== true)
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
    ...(fill === undefined ? {} : { fillFromRules: fill }),
  };
}

export const createTransaction: ChangeKind<NewTransaction, Created> = {
  parse: newTransactionOf,

  idsAsked: (asked) => [asked.id],

  touched: (written, asked) =>
    written.changed
      ? {
          ids: idsOf(written, makesPayee(asked.payee)),
          scheduleNotChecked: written.scheduleNotChecked,
          rulesNotUsed: written.rules?.notUsed ?? null,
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
        ...(await repeated(asked, stored, copy)),
      };
    }
    if (await copy.wasDeleted(asked.id)) throw deletedKey();
    const budget = await copy.budget();
    checkNewTransaction(asked, budget);
    let rules: RulesReport | undefined;
    let scheduleNotChecked: ScheduleNotChecked | null = null;
    const written = await copy.change(asked.id, async (write) => {
      const payeeId = await write.payeeIdOf(asked.payee);
      if (asked.fillFromRules === undefined) {
        scheduleNotChecked = await write.add(rowsOfTransaction(asked, payeeId));
        return;
      }
      const row = ruledRow(asked, payeeId);
      const { outcome, found } = await write.askRules(row);
      const filling = fillFromRules(asked, row, outcome, budget);
      rules = filling.report;
      scheduleNotChecked = await write.add(
        rowsOfTransaction(filling.transaction, payeeId),
        found,
      );
    });
    const schedule = await copy.readBack(() => copy.scheduleOf(asked.id));
    const parts =
      asked.parts === undefined
        ? []
        : await copy.readBack(() => copy.parts(asked.id));
    if (parts.length !== (asked.parts?.length ?? 0)) {
      throw new ActualError("write-unconfirmed");
    }
    return {
      ...written,
      parts,
      schedule,
      scheduleNotChecked,
      ...(rules === undefined ? {} : { rules }),
    };
  },
};
