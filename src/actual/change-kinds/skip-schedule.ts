// Skips the next day of a schedule that repeats (decision 0040): the day is
// named, so a repeat doesn't skip the one after.

import { addDays } from "../days.js";
import { ActualError } from "../errors.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import {
  checkNextDay,
  existingSchedule,
  NO_LATER_DAY,
} from "../schedule-rules.js";
import { standingOf } from "../schedule-status.js";
import type { ScheduleChanged, ScheduleSkip } from "../types.js";
import { checkDate, invalid } from "../write-rules.js";
import type { ChangeKind } from "./kind.js";

export const skipSchedule: ChangeKind<ScheduleSkip, ScheduleChanged> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { scheduleId, day } = value;
    return typeof scheduleId === "string" && typeof day === "string"
      ? { scheduleId, day }
      : MALFORMED;
  },

  idsAsked: (asked) => [asked.scheduleId],

  touched: ({ changed, schedule }) => (changed ? { ids: [schedule.id] } : null),

  async make({ scheduleId, day }, copy) {
    checkDate(day);
    const { schedule, terms } = existingSchedule(
      await copy.schedule(scheduleId),
    );
    const { dates } = terms;
    const standing = standingOf(schedule, copy.today());
    const { nextDate, status } = standing;
    // Later already, and that day was one of its days: a repeat.
    if (
      status !== "completed" &&
      schedule.nextDate !== null &&
      schedule.nextDate > day &&
      dates !== null &&
      (await copy.nextDay(dates, day)) === day
    ) {
      return { changed: false, previous: schedule, schedule };
    }
    checkNextDay(schedule, standing, day);
    // With nothing after it, Actual would leave it as it is.
    if (
      nextDate === null ||
      dates === null ||
      (await copy.nextDay(dates, addDays(nextDate, 1))) === null
    ) {
      throw invalid(NO_LATER_DAY);
    }
    await copy.commit((write) => write.skipSchedule(scheduleId, day));
    return copy.readBack(async () => {
      const now = (await copy.schedule(scheduleId))?.schedule;
      if (now === undefined || now.nextDate === null || now.nextDate <= day) {
        throw new ActualError("write-unconfirmed");
      }
      return { changed: true, previous: schedule, schedule: now };
    });
  },
};
