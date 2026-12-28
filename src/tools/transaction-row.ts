// One transaction as the tools answer it. A row names its account, payee
// and category without their ids, which would be most of a long answer:
// the names are what the tools take. Only a name that several share comes
// with the id, which they take too.

import * as z from "zod";
import type {
  Account,
  BudgetFormat,
  CategoryGroup,
  Payee,
  Transaction,
} from "../actual/index.js";
import { money, moneySchema } from "./money.js";
import { type Kind, namer, sharesName } from "./named.js";

const sharedId = (kind: Kind) =>
  z
    .string()
    .optional()
    .describe(`Only when more than one ${kind} has that name: which it is.`);

export const transactionSchema = z.strictObject({
  id: z.string(),
  date: z.string(),
  amount: moneySchema.describe(
    "Negative is money out, positive money in, as in Actual.",
  ),
  account: z.string().nullable(),
  accountId: sharedId("account"),
  payee: z.string().nullable(),
  payeeId: sharedId("payee"),
  category: z.string().nullable(),
  categoryId: sharedId("category"),
  notes: z.string().nullable(),
  transferTo: z
    .string()
    .optional()
    .describe(
      "Only on a transfer: the other account, whichever way the money went.",
    ),
  transferToId: sharedId("account"),
  split: z
    .strictObject({
      id: z.string(),
      notes: z.string().nullable(),
      amount: moneySchema
        .nullable()
        .describe(
          "The whole split's amount, on each of its parts: not to be added up. Null if the whole wasn't found.",
        ),
    })
    .optional()
    .describe(
      "Only on a part of a split: the split it belongs to. Parts of one split share its id.",
    ),
  startingBalance: z
    .literal(true)
    .optional()
    .describe("Only on the row an account started with."),
  schedule: z
    .strictObject({ id: z.string(), name: z.string().nullable() })
    .optional()
    .describe(
      "Only when it is linked to a schedule as its payment; on a part of a split, the split is.",
    ),
  cleared: z.boolean(),
  reconciled: z.literal(true).optional(),
});

export type DescribedTransaction = z.infer<typeof transactionSchema>;

/** What a row's ids are named from, and its amount written with. */
export interface NamedBudget {
  readonly accounts: readonly Account[];
  readonly groups: readonly CategoryGroup[];
  readonly payees: readonly Payee[];
  readonly format: BudgetFormat;
}

/** Describes a budget's rows, one at a time. */
export function describer(
  budget: NamedBudget,
): (row: Transaction) => DescribedTransaction {
  const { accounts, groups, payees, format } = budget;
  const accountOf = namer(accounts);
  const payeeOf = namer(payees);
  const categories = groups.flatMap((group) => group.categories);
  const categoryOf = namer(categories);
  const sharedAccount = sharesName(accounts);
  const sharedPayee = sharesName(payees);
  const sharedCategory = sharesName(categories);
  return (row) => {
    const account = accountOf(row.accountId);
    const payee = payeeOf(row.payeeId);
    const category = categoryOf(row.categoryId);
    const other = accountOf(row.transferAccountId);
    return {
      id: row.id,
      date: row.date,
      amount: money(row.amount, format),
      account: account?.name ?? null,
      ...(sharedAccount(account) ? { accountId: account?.id } : {}),
      payee: payee?.name ?? null,
      ...(sharedPayee(payee) ? { payeeId: payee?.id } : {}),
      category: category?.name ?? null,
      ...(sharedCategory(category) ? { categoryId: category?.id } : {}),
      notes: row.notes,
      ...(other === null ? {} : { transferTo: other.name }),
      ...(sharedAccount(other) ? { transferToId: other?.id } : {}),
      ...(row.parentId === null
        ? {}
        : {
            split: {
              id: row.parentId,
              notes: row.parentNotes,
              amount:
                row.parentAmount === null
                  ? null
                  : money(row.parentAmount, format),
            },
          }),
      ...(row.startingBalance ? { startingBalance: true as const } : {}),
      ...(row.schedule === null ? {} : { schedule: row.schedule }),
      cleared: row.cleared,
      ...(row.reconciled ? { reconciled: true as const } : {}),
    };
  };
}
