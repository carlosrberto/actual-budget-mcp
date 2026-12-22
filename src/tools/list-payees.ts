// list_payees: the budget's payees by name, a page at a time, as a
// budget with years of bank imports has thousands. Actual also keeps
// one payee per account, which marks a transfer to it: those are left
// out unless asked for.

import * as z from "zod";
import type { Payee } from "../actual/index.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import { leftOutOf, leftOutSchema } from "./left-out.js";
import { nextOffsetSchema, pageInput, pageOf } from "./paging.js";
import { contains } from "./text.js";

const input = z.strictObject({
  search: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Only payees whose name contains this text; upper or lower case and accents don't matter.",
    ),
  includeTransfers: z
    .boolean()
    .default(false)
    .describe("Also list the payees that stand for a transfer to an account."),
  ...pageInput(100, 200),
});

const output = z.strictObject({
  payees: z.array(
    z.strictObject({
      id: z.string(),
      name: z.string(),
      transferAccountId: z
        .string()
        .optional()
        .describe("Set on a transfer payee: the account it stands for."),
    }),
  ),
  total: z.int().describe("Every payee that matches, listed here or not."),
  nextOffset: nextOffsetSchema,
  leftOut: leftOutSchema,
});

export type ListPayeesOutput = z.infer<typeof output>;

/** The answer, from what the adapter read. */
export function describePayees(
  payees: readonly Payee[],
  asked: z.output<typeof input>,
): ListPayeesOutput {
  const { search, includeTransfers } = asked;
  const matches = payees.filter(
    (payee) => search === undefined || contains(payee.name, search),
  );
  const listed = matches.filter(
    (payee) => includeTransfers || payee.transferAccountId === null,
  );
  const page = pageOf(listed, asked);
  return {
    payees: page.items.map(({ id, name, transferAccountId }) => ({
      id,
      name,
      ...(transferAccountId === null ? {} : { transferAccountId }),
    })),
    total: listed.length,
    nextOffset: page.nextOffset,
    leftOut: leftOutOf([
      {
        what: "transfer payees",
        count: matches.length - listed.length,
        why: "Each stands for a transfer to an account, not for someone paid. Call again with includeTransfers: true to list them.",
      },
    ]),
  };
}

export const listPayees = defineTool({
  name: "list_payees",
  title: "List payees",
  description:
    "Lists the budget's payees by name, with their ids, optionally only those whose name contains `search`. A page at a time: `total` counts every match and `nextOffset` continues. It has no amounts: get_spending_summary by payee and search_transactions do.",
  input,
  output,
  hints: READS_ONLY,
  run: (asked, { budget }) =>
    budget.read(async (reader) => describePayees(await reader.payees(), asked)),
});
