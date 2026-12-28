// Creates a schedule (decision 0040): a plan, which adds nothing to an
// account now.

import { ActualError } from "../errors.js";
import { isUuid } from "../ids.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import {
  checkScheduleAmount,
  checkScheduleDates,
  checkScheduleName,
  hasTerms,
  type StoredSchedule,
} from "../schedule-rules.js";
import type { NewSchedule, Payee, ScheduleCreated } from "../types.js";
import {
  accountOf,
  type BudgetParts,
  checkPayee,
  invalid,
  isPayee,
} from "../write-rules.js";
import type { ChangeKind } from "./kind.js";
import { amountFrom, datesFrom } from "./schedule-args.js";
import { payeeOf } from "./stored.js";
import { makesPayee } from "./touched.js";

/** Whether it is the schedule asked for, in every field that is asked. */
function isAsAsked(
  { schedule, terms }: StoredSchedule,
  asked: NewSchedule,
  payees: readonly Payee[],
): boolean {
  return (
    schedule.name === asked.name &&
    schedule.accountId === asked.accountId &&
    isPayee(schedule.payeeId, asked.payee, payees) &&
    schedule.postsAutomatically === asked.postsAutomatically &&
    hasTerms(terms, asked)
  );
}

/** A payee, or the other account of a transfer. */
function checkWho(asked: NewSchedule, budget: BudgetParts): void {
  const { accountId, payee } = asked;
  if (accountOf(accountId, budget).closed) {
    throw invalid("That account is closed.");
  }
  const id = "id" in payee ? payee.id : null;
  const other = budget.payees.find((it) => it.id === id)?.transferAccountId;
  if (other === undefined || other === null) {
    checkPayee(payee, budget);
    return;
  }
  if (other === accountId) {
    throw invalid("A transfer is between two different accounts.");
  }
  if (accountOf(other, budget).closed) {
    throw invalid("The account to transfer to is closed.");
  }
}

export const createSchedule: ChangeKind<NewSchedule, ScheduleCreated> = {
  parse(value) {
    if (!isRecord(value)) return MALFORMED;
    const { id, name, accountId, postsAutomatically } = value;
    const payee = payeeOf(value.payee);
    const amount = amountFrom(value.amount);
    const dates = datesFrom(value.dates);
    return typeof id === "string" &&
      typeof name === "string" &&
      typeof accountId === "string" &&
      typeof postsAutomatically === "boolean" &&
      payee !== MALFORMED &&
      payee !== null &&
      amount !== MALFORMED &&
      dates !== MALFORMED
      ? { id, name, accountId, payee, amount, dates, postsAutomatically }
      : MALFORMED;
  },

  idsAsked: (asked) => [asked.id],

  touched({ changed, schedule }, { payee }) {
    if (!changed) return null;
    const { id, payeeId } = schedule;
    return {
      ids: makesPayee(payee) && payeeId !== null ? [id, payeeId] : [id],
    };
  },

  async make(asked, copy) {
    const stored = await copy.schedule(asked.id);
    if (stored !== null) {
      if (!isAsAsked(stored, asked, await copy.payees())) {
        throw invalid(
          "This request key was used for a different schedule, or that schedule was changed since: nothing was created. A new schedule needs a new key.",
        );
      }
      return { changed: false, schedule: stored.schedule };
    }
    if (await copy.scheduleWasDeleted(asked.id)) {
      throw invalid(
        "The schedule made with that request key was deleted since: a new schedule needs a new key.",
      );
    }
    if (!isUuid(asked.id)) throw invalid("The schedule's id must be a UUID.");
    checkScheduleName(asked.name, await copy.scheduleRefs());
    checkWho(asked, await copy.budget());
    checkScheduleAmount(asked.amount);
    await checkScheduleDates(asked.dates, copy.today(), copy.nextDay);
    await copy.commit(async (write) => {
      const payeeId = await write.payeeIdOf(asked.payee);
      if (payeeId === null) throw new ActualError("actual-error");
      await write.createSchedule(asked, payeeId);
    });
    return copy.readBack(async () => {
      const now = await copy.schedule(asked.id);
      if (now === null || !isAsAsked(now, asked, await copy.payees())) {
        throw new ActualError("write-unconfirmed");
      }
      return { changed: true, schedule: now.schedule };
    });
  },
};
