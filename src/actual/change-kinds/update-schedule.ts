// Changes how much a schedule expects, when it falls, or both (decision
// 0040). Payments already linked to it keep their link.

import { ActualError } from "../errors.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import {
  checkScheduleDates,
  checkScheduleUpdate,
  existingSchedule,
  hasTerms,
  pendingTerms,
} from "../schedule-rules.js";
import type { ScheduleChanged, ScheduleUpdate } from "../types.js";
import type { ChangeKind } from "./kind.js";
import { amountFrom, datesFrom } from "./schedule-args.js";

function currentFrom(
  value: unknown,
): ScheduleUpdate["current"] | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const amount = value.amount === null ? null : amountFrom(value.amount);
  const dates = value.dates === null ? null : datesFrom(value.dates);
  return amount === MALFORMED || dates === MALFORMED
    ? MALFORMED
    : { amount, dates };
}

function toFrom(value: unknown): ScheduleUpdate["to"] | typeof MALFORMED {
  if (!isRecord(value)) return MALFORMED;
  const amount =
    value.amount === undefined ? undefined : amountFrom(value.amount);
  const dates = value.dates === undefined ? undefined : datesFrom(value.dates);
  if (amount === MALFORMED || dates === MALFORMED) return MALFORMED;
  return {
    ...(amount === undefined ? {} : { amount }),
    ...(dates === undefined ? {} : { dates }),
  };
}

export const updateSchedule: ChangeKind<ScheduleUpdate, ScheduleChanged> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { scheduleId } = value;
    const current = currentFrom(value.current);
    const to = toFrom(value.to);
    return typeof scheduleId === "string" &&
      current !== MALFORMED &&
      to !== MALFORMED
      ? { scheduleId, current, to }
      : MALFORMED;
  },

  idsAsked: (asked) => [asked.scheduleId],

  touched: ({ changed, schedule }) => (changed ? { ids: [schedule.id] } : null),

  async make(asked, copy) {
    const stored = existingSchedule(await copy.schedule(asked.scheduleId));
    const { schedule: previous, terms } = stored;
    const pending = pendingTerms(terms, asked);
    // Already so: a repeat, whatever it says the schedule is.
    if (Object.keys(pending).length === 0) {
      return { changed: false, previous, schedule: previous };
    }
    checkScheduleUpdate(stored, asked, pending);
    if (pending.dates !== undefined) {
      await checkScheduleDates(pending.dates, copy.today(), copy.nextDay);
    }
    await copy.commit((write) =>
      write.updateSchedule(previous.id, pending, terms.approximateDay),
    );
    return copy.readBack(async () => {
      const now = await copy.schedule(previous.id);
      if (now === null || !hasTerms(now.terms, asked.to)) {
        throw new ActualError("write-unconfirmed");
      }
      return { changed: true, previous, schedule: now.schedule };
    });
  },
};
