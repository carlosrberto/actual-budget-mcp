// Adds the transaction that pays a schedule's next day, linked to it, or both
// sides of a transfer, and moves the next date on when Actual wouldn't by
// itself (decision 0040). Both are in the copy before the one sync: a repeat
// that finds the transaction knows that the date was moved with it.

import { ActualError } from "../errors.js";
import {
  linkedTo,
  type NewRow,
  rowsOfTransaction,
  rowsOfTransfer,
} from "../new-rows.js";
import { isRecord, isTextOrNull, MALFORMED } from "../plain-data.js";
import { fillFromRules, reportOfRepeat } from "../rule-fill.js";
import {
  checkNextDay,
  checkPayable,
  existingSchedule,
  movesOn,
  type StoredSchedule,
  UNKNOWN_LATER_DAY,
} from "../schedule-rules.js";
import { standingOf } from "../schedule-status.js";
import { checkNewTransfer } from "../transfer-rules.js";
import type {
  NewTransaction,
  NewTransfer,
  RulesReport,
  SchedulePaid,
  SchedulePayment,
  Transaction,
} from "../types.js";
import {
  type BudgetParts,
  checkNewTransaction,
  deletedKey,
  invalid,
  usedKey,
} from "../write-rules.js";
import type { ChangeCopy, ChangeKind } from "./kind.js";

/** The payment as a new transaction from `accountId` to `payeeId`. */
function transactionOf(
  asked: SchedulePayment,
  accountId: string,
  payeeId: string | null,
): NewTransaction {
  const { id, date, amount, categoryId, notes, cleared } = asked;
  return {
    id,
    accountId,
    date,
    amount,
    payee: payeeId === null ? null : { id: payeeId },
    categoryId,
    notes,
    cleared,
  };
}

/** The same as a transfer: `id` is the side on the schedule's own account. */
function transferOf(
  asked: SchedulePayment,
  accountId: string,
  otherAccountId: string,
): NewTransfer {
  const { date, amount, categoryId, notes, cleared } = asked;
  const own = { id: asked.id, accountId };
  const other = { id: asked.otherId, accountId: otherAccountId };
  const [from, to] = amount < 0 ? [own, other] : [other, own];
  return {
    fromId: from.id,
    toId: to.id,
    fromAccountId: from.accountId,
    toAccountId: to.accountId,
    date,
    amount: Math.abs(amount),
    categoryId,
    notes,
    cleared,
  };
}

/** The other account, when the schedule's payee stands for one. */
const transferAccountOf = (
  payeeId: string | null,
  { payees }: Pick<BudgetParts, "payees">,
) => payees.find(({ id }) => id === payeeId)?.transferAccountId ?? null;

async function rowOf(id: string, copy: ChangeCopy) {
  return (await copy.transaction(id))?.transaction ?? null;
}

/** Whether the rows found are the payment asked for, in every field it sets. */
function isAsAsked(
  own: Transaction,
  other: Transaction | null,
  asked: SchedulePayment,
): boolean {
  const { date, amount, categoryId, notes, cleared, scheduleId } = asked;
  // Of a transfer, either side may be the one with the category.
  const category = own.categoryId ?? other?.categoryId ?? null;
  const sides = other === null ? [own] : [own, other];
  return (
    own.amount === amount &&
    (other === null
      ? own.transferId === null
      : other.amount === -amount && own.transferId === other.id) &&
    (categoryId === null || category === categoryId) &&
    sides.every(
      (row) =>
        row.date === date &&
        row.cleared === cleared &&
        (notes === null || row.notes === notes) &&
        row.schedule?.id === scheduleId,
    )
  );
}

/** What the first call answered, which may have been lost. */
async function repeated(
  asked: SchedulePayment,
  own: Transaction,
  copy: ChangeCopy,
): Promise<SchedulePaid> {
  const other = await rowOf(asked.otherId, copy);
  if (!isAsAsked(own, other, asked)) throw usedKey();
  const { schedule } = existingSchedule(await copy.schedule(asked.scheduleId));
  const answer = { transaction: own, other, changed: false, schedule };
  if (asked.fillFromRules === undefined || other !== null) return answer;
  const wanted = transactionOf(asked, own.accountId, own.payeeId);
  const [row] = linkedTo(
    asked.scheduleId,
    rowsOfTransaction(wanted, own.payeeId),
  );
  if (row === undefined) throw new ActualError("actual-error");
  const { outcome } = await copy.askRulesAgain(row);
  const filling = fillFromRules(wanted, row, outcome, await copy.budget());
  return { ...answer, rules: reportOfRepeat(filling, own) };
}

/** Whether the next date is past the day paid, or the schedule over. */
const isMovedOn = ({ schedule }: StoredSchedule, day: string) =>
  schedule.completed || (schedule.nextDate !== null && schedule.nextDate > day);

export const paySchedule: ChangeKind<SchedulePayment, SchedulePaid> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { id, otherId, scheduleId, dueDate, date, amount } = value;
    const { categoryId, notes, cleared, fillFromRules: fill } = value;
    return typeof id === "string" &&
      typeof otherId === "string" &&
      typeof scheduleId === "string" &&
      typeof dueDate === "string" &&
      typeof date === "string" &&
      typeof amount === "number" &&
      isTextOrNull(categoryId) &&
      isTextOrNull(notes) &&
      typeof cleared === "boolean" &&
      (fill === undefined || fill === true)
      ? {
          id,
          otherId,
          scheduleId,
          dueDate,
          date,
          amount,
          categoryId,
          notes,
          cleared,
          ...(fill === undefined ? {} : { fillFromRules: fill }),
        }
      : MALFORMED;
  },

  idsAsked: (asked) => [asked.id],

  touched: ({ changed, transaction, other, schedule, rules }) =>
    changed
      ? {
          ids: [
            transaction.id,
            ...(other === null ? [] : [other.id]),
            schedule.id,
          ],
          rulesNotUsed: rules?.notUsed ?? null,
        }
      : null,

  async make(asked, copy) {
    const there = await rowOf(asked.id, copy);
    if (there !== null) return repeated(asked, there, copy);
    if (await copy.wasDeleted(asked.id)) throw deletedKey();
    const { scheduleId, dueDate } = asked;
    const today = copy.today();
    const stored = existingSchedule(await copy.schedule(scheduleId));
    const { schedule, terms } = stored;
    checkNextDay(schedule, standingOf(schedule, today), dueDate);
    const budget = await copy.budget();
    const accountId = checkPayable(stored, asked, budget);
    const { payeeId } = schedule;
    const otherAccountId = transferAccountOf(payeeId, budget);
    const moves = movesOn(stored, asked, today);
    const later = await copy.laterDay(terms.actualDate, dueDate);
    // Neither moved on nor completed on a guess.
    if (moves && later.kind === "unknown") throw invalid(UNKNOWN_LATER_DAY);

    const wanted = transactionOf(asked, accountId, payeeId);
    let rows: readonly NewRow[];
    if (otherAccountId === null) {
      checkNewTransaction(wanted, budget);
      rows = rowsOfTransaction(wanted, payeeId);
    } else {
      const transfer = transferOf(asked, accountId, otherAccountId);
      checkNewTransfer(transfer, budget);
      rows = rowsOfTransfer(transfer, budget);
    }
    const found = { scheduleId, notChecked: null };
    let rules: RulesReport | undefined;
    await copy.commit(async (write) => {
      const [row] = linkedTo(scheduleId, rows);
      if (
        asked.fillFromRules !== undefined &&
        otherAccountId === null &&
        row !== undefined
      ) {
        // Linked, so the schedule's own rule is run, and no other's.
        const { outcome } = await write.askRules(row);
        const filling = fillFromRules(wanted, row, outcome, budget);
        rules = filling.report;
        rows = rowsOfTransaction(filling.transaction, payeeId);
      }
      await write.add(rows, found);
      if (!moves) return;
      if (later.kind === "none") await write.completeSchedule(scheduleId);
      else await write.skipSchedule(scheduleId, dueDate);
    });
    return copy.readBack(async () => {
      const own = await rowOf(asked.id, copy);
      const other =
        otherAccountId === null ? null : await rowOf(asked.otherId, copy);
      const now = await copy.schedule(scheduleId);
      if (
        own === null ||
        (otherAccountId !== null && other === null) ||
        !isAsAsked(own, other, asked) ||
        now === null ||
        (moves && !isMovedOn(now, dueDate))
      ) {
        throw new ActualError("write-unconfirmed");
      }
      return {
        transaction: own,
        other,
        changed: true,
        schedule: now.schedule,
        ...(rules === undefined ? {} : { rules }),
      };
    });
  },
};
