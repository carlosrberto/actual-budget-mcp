// Adds several plain transactions to one account, all of them or none
// (decision 0039): each checked as create-transaction.ts checks one, every
// new payee made once, each filled in by the rules and linked to the schedule
// it pays apart, and all sent in one message.

import { ActualError, type ActualErrorCode } from "../errors.js";
import { rowsOfTransaction } from "../new-rows.js";
import { byReason } from "../places.js";
import { isRecord, MALFORMED } from "../plain-data.js";
import { fillFromRules } from "../rule-fill.js";
import type {
  Created,
  CreatedMany,
  NewTransaction,
  NewTransactions,
  RulesReport,
  Transaction,
} from "../types.js";
import {
  type BudgetParts,
  checkNewTransaction,
  checkRepeat,
  invalid,
  type StoredRow,
  usedKey,
} from "../write-rules.js";
import { newTransactionOf, repeated, ruledRow } from "./create-transaction.js";
import type { ChangeCopy, ChangeKind, ChangeWriter, RowGroup } from "./kind.js";
import { makesPayee } from "./touched.js";

/** The most one call adds: what one statement's comparison takes. */
export const MAX_ADDED = 100;

/** The longest reason of a refusal: room to place each one refused. */
export const MAX_ADDED_REASON = 1500;

/** What is wrong with the list by itself, before a budget is looked at. */
export function checkAddList({ transactions }: NewTransactions): void {
  if (transactions.length === 0 || transactions.length > MAX_ADDED) {
    throw invalid(`Give 1 to ${MAX_ADDED} transactions.`);
  }
  const [first] = transactions;
  const ids = new Set(transactions.map(({ id }) => id));
  if (ids.size !== transactions.length) {
    throw invalid("Two of the transactions have the same id.");
  }
  if (transactions.some(({ accountId }) => accountId !== first?.accountId)) {
    throw invalid("All the transactions must be of one account.");
  }
  if (transactions.some(({ parts }) => parts !== undefined)) {
    throw invalid("These transactions are plain: a split has its own tool.");
  }
}

/** Why one is refused, as the call is told it. */
interface Refusal {
  readonly code: ActualErrorCode;
  readonly why: string;
}

const NOTHING_ADDED = "Nothing was added.";

/**
 * Refuses them all, naming those at fault by their place in the list,
 * grouped by why (places.ts): `refusalOf` says it, or null. One code for
 * all, or `invalid-request`.
 */
function refuseEach<T>(
  items: readonly T[],
  refusalOf: (item: T, index: number) => Refusal | null,
): void {
  const refused = items.flatMap((item, index) => {
    const refusal = refusalOf(item, index);
    return refusal === null ? [] : [{ index, ...refusal }];
  });
  const [first] = refused;
  if (first === undefined) return;
  const same = refused.every(({ code }) => code === first.code);
  throw new ActualError(same ? first.code : "invalid-request", {
    reason: `${NOTHING_ADDED} ${byReason("transactions", refused, MAX_ADDED_REASON - NOTHING_ADDED.length - 1)}`,
  });
}

/** What a check refuses, by its code and fixed reason: nothing else is quoted. */
function refusalIn(check: () => void): Refusal | null {
  try {
    check();
    return null;
  } catch (thrown) {
    if (!(thrown instanceof ActualError)) throw thrown;
    return { code: thrown.code, why: thrown.reason ?? `${thrown.code}.` };
  }
}

/** Throws unless each can be stored as asked, naming every one that can't. */
function checkEach(asked: NewTransactions, budget: BudgetParts): void {
  refuseEach(asked.transactions, (item) =>
    refusalIn(() => checkNewTransaction(item, budget)),
  );
}

/** A payee's name as two names of one payee are compared (write-rules.ts). */
const keyOf = (name: string) => name.trim().toLocaleLowerCase("en-US");

/** The new payees asked for, each once however many ask for it. */
function newNames(transactions: readonly NewTransaction[]): string[] {
  const names = new Map<string, string>();
  for (const { payee } of transactions) {
    if (payee === null || !("newName" in payee)) continue;
    const key = keyOf(payee.newName);
    if (!names.has(key)) names.set(key, payee.newName);
  }
  return [...names.values()];
}

/** Makes each new payee, then each transaction's rows, rules run one by one. */
async function rowsOfEach(
  asked: NewTransactions,
  budget: BudgetParts,
  write: ChangeWriter,
): Promise<{
  groups: RowGroup[];
  rules: (RulesReport | undefined)[];
}> {
  // Every payee is made before any rule is run: a rule that made one
  // between two runs would be told from those only by when it came.
  const made = new Map<string, string | null>();
  for (const name of newNames(asked.transactions)) {
    made.set(keyOf(name), await write.payeeIdOf({ newName: name }));
  }
  const groups: RowGroup[] = [];
  const rules: (RulesReport | undefined)[] = [];
  for (const item of asked.transactions) {
    const { payee } = item;
    const payeeId =
      payee === null
        ? null
        : "id" in payee
          ? payee.id
          : (made.get(keyOf(payee.newName)) ?? null);
    if (item.fillFromRules === undefined) {
      groups.push({ rows: rowsOfTransaction(item, payeeId) });
      rules.push(undefined);
      continue;
    }
    const row = ruledRow(item, payeeId);
    const { outcome, found } = await write.askRules(row);
    const filling = fillFromRules(item, row, outcome, budget);
    groups.push({
      rows: rowsOfTransaction(filling.transaction, payeeId),
      found,
    });
    rules.push(filling.report);
  }
  return { groups, rules };
}

const DELETED =
  "the transaction this request key made in this place was deleted since: a new list needs a new key.";

/** Whether some of them are there and some not: never what one call made. */
const PARTLY =
  "This request key added some of these transactions and not the others, or they were changed since: nothing was added. A list that isn't the first one needs a new key.";

async function repeat(
  asked: NewTransactions,
  stored: readonly StoredRow[],
  copy: ChangeCopy,
): Promise<CreatedMany> {
  const payees = await copy.payees();
  refuseEach(asked.transactions, (item, index) => {
    const there = stored[index];
    if (there === undefined || there.transaction.isSplit) {
      return { code: "invalid-request", why: usedKey().reason ?? "" };
    }
    return refusalIn(() => checkRepeat(there.transaction, item, payees));
  });
  const transactions: Created[] = [];
  for (const [index, item] of asked.transactions.entries()) {
    const there = stored[index];
    if (there === undefined) throw new ActualError("actual-error");
    transactions.push({
      transaction: there.transaction,
      parts: [],
      changed: false,
      ...(await repeated(item, there, copy)),
    });
  }
  return { changed: false, transactions };
}

/** What a call left, read back by each id. */
async function readEach(
  asked: NewTransactions,
  copy: ChangeCopy,
): Promise<{ transaction: Transaction; schedule: Created["schedule"] }[]> {
  return copy.readBack(async () => {
    const read = [];
    for (const { id } of asked.transactions) {
      const stored = await copy.transaction(id);
      if (stored === null) throw new ActualError("write-unconfirmed");
      read.push({
        transaction: stored.transaction,
        schedule: await copy.scheduleOf(id),
      });
    }
    return read;
  });
}

export const createTransactions: ChangeKind<NewTransactions, CreatedMany> = {
  parse(value) {
    if (!isRecord(value) || !Array.isArray(value.transactions)) {
      return MALFORMED;
    }
    const transactions: NewTransaction[] = [];
    for (const item of value.transactions) {
      const parsed = newTransactionOf(item);
      if (parsed === MALFORMED) return MALFORMED;
      transactions.push(parsed);
    }
    return { transactions };
  },

  maxReason: MAX_ADDED_REASON,

  idsAsked: (asked) => asked.transactions.map(({ id }) => id),

  touched(made, asked) {
    if (!made.changed) return null;
    const ids = made.transactions.map(({ transaction }) => transaction.id);
    const payees = made.transactions.flatMap(({ transaction }, index) =>
      makesPayee(asked.transactions[index]?.payee) &&
      transaction.payeeId !== null
        ? [transaction.payeeId]
        : [],
    );
    const first = <T>(values: readonly (T | null | undefined)[]) =>
      values.find((value) => value !== null && value !== undefined) ?? null;
    return {
      ids: [...ids, ...new Set(payees)],
      scheduleNotChecked: first(
        made.transactions.map(({ scheduleNotChecked }) => scheduleNotChecked),
      ),
      rulesNotUsed: first(made.transactions.map(({ rules }) => rules?.notUsed)),
    };
  },

  async make(asked, copy) {
    checkAddList(asked);
    const stored: StoredRow[] = [];
    for (const { id } of asked.transactions) {
      const there = await copy.transaction(id);
      if (there !== null) stored.push(there);
    }
    if (stored.length === asked.transactions.length) {
      return repeat(asked, stored, copy);
    }
    const deleted: boolean[] = [];
    for (const { id } of asked.transactions) {
      deleted.push(await copy.wasDeleted(id));
    }
    refuseEach(deleted, (gone) =>
      gone ? { code: "invalid-request", why: DELETED } : null,
    );
    if (stored.length > 0) throw invalid(PARTLY);
    const budget = await copy.budget();
    checkEach(asked, budget);
    let rules: (RulesReport | undefined)[] = [];
    let notChecked: Created["scheduleNotChecked"][] = [];
    await copy.commit(async (write) => {
      const each = await rowsOfEach(asked, budget, write);
      rules = each.rules;
      notChecked = [...(await write.addEach(each.groups))];
    });
    const read = await readEach(asked, copy);
    return {
      changed: true,
      transactions: read.map(({ transaction, schedule }, index) => {
        const report = rules[index];
        return {
          transaction,
          parts: [],
          changed: true,
          schedule,
          scheduleNotChecked: notChecked[index] ?? null,
          ...(report === undefined ? {} : { rules: report }),
        };
      }),
    };
  },
};
