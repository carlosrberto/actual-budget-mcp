// What a change touched, as several kinds say it.

import type { NewTransaction, Transaction, Written } from "../types.js";
import type { TouchedBefore } from "./kind.js";

/** The ids of what a transaction had, those `now` has too left out. */
export function beforeOf(was: Transaction, now?: Transaction): TouchedBefore {
  const lost = (field: "accountId" | "payeeId" | "categoryId") => {
    const id = was[field];
    return id === null || id === now?.[field] ? undefined : id;
  };
  const account = lost("accountId");
  const payee = lost("payeeId");
  const category = lost("categoryId");
  const schedule = was.schedule?.id;
  return {
    ...(account === undefined ? {} : { account }),
    ...(payee === undefined ? {} : { payee }),
    ...(category === undefined ? {} : { category }),
    ...(schedule === undefined || schedule === now?.schedule?.id
      ? {}
      : { schedule }),
  };
}

export const makesPayee = (
  payee: NewTransaction["payee"] | undefined,
): boolean => payee !== undefined && payee !== null && "newName" in payee;

/** The row written, and the payee made for it if one was. */
export function idsOf({ transaction }: Written, madePayee: boolean): string[] {
  const { id, payeeId } = transaction;
  return madePayee && payeeId !== null ? [id, payeeId] : [id];
}
