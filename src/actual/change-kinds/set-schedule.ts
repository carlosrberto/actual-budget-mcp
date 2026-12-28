// Links a transaction to the schedule it paid, or unlinks it (decision 0040).
// Of a transfer both sides, as Actual links its own. The schedule's next date
// isn't touched: linking an old payment must not skip a coming one.

import { ActualError } from "../errors.js";
import { isRecord, isTextOrNull, MALFORMED } from "../plain-data.js";
import {
  checkCanPay,
  checkLink,
  existingSchedule,
  paysDay,
  type StoredSchedule,
} from "../schedule-rules.js";
import { standingOf } from "../schedule-status.js";
import type { ScheduleLink, ScheduleLinked, Transaction } from "../types.js";
import type { ChangeCopy, ChangeKind } from "./kind.js";
import { existing } from "./stored.js";

/** The transfer's other side; a part of a split pays nothing by itself. */
async function otherSide(
  { transferId }: Transaction,
  copy: ChangeCopy,
): Promise<Transaction | null> {
  if (transferId === null) return null;
  const other = (await copy.transaction(transferId))?.transaction ?? null;
  return other?.parentId === null ? other : null;
}

/**
 * Whether it pays the next day; `unpaid` is the schedule as it would be
 * without it, so a repeat answers as the first call did.
 */
function paysNext(
  unpaid: StoredSchedule | null,
  { date }: Transaction,
  today: string,
): boolean | null {
  if (unpaid === null) return null;
  const { status, nextDate } = standingOf(unpaid.schedule, today);
  return status === "completed" || nextDate === null
    ? null
    : paysDay(unpaid, nextDate, date);
}

export const setSchedule: ChangeKind<ScheduleLink, ScheduleLinked> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { transactionId, from, to } = value;
    return typeof transactionId === "string" &&
      isTextOrNull(from) &&
      isTextOrNull(to)
      ? { transactionId, from, to }
      : MALFORMED;
  },

  idsAsked: (asked) => [asked.transactionId],

  touched({ changed, transaction, otherId, schedule, previous }) {
    if (!changed) return null;
    return {
      ids: [transaction.id, otherId, schedule?.id ?? null].filter(
        (id) => id !== null,
      ),
      ...(previous === null ? {} : { before: { schedule: previous.id } }),
    };
  },

  async make(asked, copy) {
    const { transaction } = existing(
      await copy.transaction(asked.transactionId),
    );
    checkCanPay(transaction);
    const other = await otherSide(transaction, copy);
    const rows = other === null ? [transaction] : [transaction, other];
    const ids = rows.map(({ id }) => id);
    const { to } = asked;
    const unpaid =
      to === null ? null : existingSchedule(await copy.schedule(to, ids));
    const answer = async () => ({
      previous: transaction.schedule,
      schedule:
        to === null ? null : ((await copy.schedule(to))?.schedule ?? null),
      otherId: other?.id ?? null,
      paysNextDate: paysNext(unpaid, transaction, copy.today()),
    });
    const linked = (row: Transaction) => (row.schedule?.id ?? null) === to;
    // Already so: a repeat, whatever it says it replaces.
    if (rows.every(linked)) {
      return { transaction, changed: false, ...(await answer()) };
    }
    checkLink(rows, asked, await copy.budget());
    const written = await copy.change(transaction.id, (write) =>
      write.update(...ids.map((id) => ({ id, schedule: to }))),
    );
    return copy.readBack(async () => {
      const now = await otherSide(written.transaction, copy);
      const both =
        now === null ? [written.transaction] : [written.transaction, now];
      if (both.length !== rows.length || !both.every(linked)) {
        throw new ActualError("write-unconfirmed");
      }
      return { ...written, ...(await answer()) };
    });
  },
};
