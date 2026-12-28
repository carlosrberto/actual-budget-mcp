// get_statement_comparison: compares the lines of a bank statement with one
// account, and changes nothing (decision 0039). How a line is matched is
// statement-match.ts; here are the arguments, the one read and the answer.
//
// The bank's description of a line isn't taken: nothing matches by it, so
// the client keeps it and finds its line by its place in the list. Text from
// outside then never reaches this server.

import * as z from "zod";
import { MAX_ADDED } from "../actual/change-kinds/create-transactions.js";
import { addDays, daysBetween } from "../actual/days.js";
import type {
  Account,
  BudgetFormat,
  Payee,
  Transaction,
} from "../actual/index.js";
import { byReason } from "../actual/places.js";
import { defineTool, READS_ONLY } from "./define-tool.js";
import { leftOutOf, leftOutSchema } from "./left-out.js";
import {
  currencyOf,
  currencySchema,
  money,
  moneySchema,
  signedCents,
} from "./money.js";
import { namedInput, namedSchema, namer, pick } from "./named.js";
import { daySchema } from "./periods.js";
import {
  compareLines,
  MATCH_DAYS,
  type Period,
  type StatementLine,
} from "./statement-match.js";
import { statementAmountInput } from "./transaction-input.js";
import { ToolFailure } from "./types.js";

/** The most lines one call compares: as many as one call adds. */
export const MAX_LINES = MAX_ADDED;
/** The most it lists only in Actual: one page of search_transactions. */
const MAX_LISTED = 100;
/** The longest period one call covers. */
const MAX_DAYS = 366;

const lineInput = z.strictObject({
  date: daySchema.describe("The line's day, YYYY-MM-DD."),
  amount: statementAmountInput,
});

const input = z.strictObject({
  account: namedInput("account"),
  lines: z
    .array(lineInput)
    .min(1)
    .max(MAX_LINES)
    .describe(
      `1 to ${MAX_LINES} lines of the statement, in its order, each with its day and amount only. A longer statement is compared in parts, by period.`,
    ),
  start: daySchema
    .optional()
    .describe(
      "The statement's first day, YYYY-MM-DD. Default: the earliest line's.",
    ),
  end: daySchema
    .optional()
    .describe(
      `The statement's last day, included; at most ${MAX_DAYS} days in all. Default: the latest line's.`,
    ),
});

const rowSchema = z.strictObject({
  id: z
    .string()
    .describe("What update_transactions_cleared takes as `transactionId`."),
  date: z.string(),
  amountCents: z.int().describe("Negative is money out, as in Actual."),
  payee: z.string().nullable(),
  cleared: z.boolean(),
  reconciled: z.literal(true).optional(),
  split: z
    .literal(true)
    .optional()
    .describe("Only on a split: its whole, which the bank shows as one."),
  transferTo: z
    .string()
    .optional()
    .describe("Only on a transfer: the other account."),
  outsidePeriod: z
    .literal(true)
    .optional()
    .describe(
      "Only when it is dated before `start` or after `end`: the line of another period may be it too.",
    ),
});

const lineSchema = z.strictObject({
  line: z
    .int()
    .describe("The line's place in `lines`, from 0: find its text there."),
  date: z.string(),
  amount: moneySchema,
});

const output = z.strictObject({
  currency: currencySchema,
  account: namedSchema,
  start: z.string(),
  end: z.string(),
  counts: z.strictObject({
    lines: z.int(),
    matched: z.int(),
    missing: z.int(),
    doubtful: z.int().describe("The lines in `doubtful`, all entries."),
    onlyInActual: z.int().describe("All of them, also those not listed."),
  }),
  matched: z
    .array(lineSchema.extend({ transaction: rowSchema }))
    .describe("Lines with one transaction that can be theirs, and only one."),
  missing: z
    .array(lineSchema)
    .describe("Lines that no transaction of the account can be."),
  doubtful: z
    .array(
      z.strictObject({
        lines: z.array(lineSchema),
        candidates: z.array(rowSchema),
        missingAtLeast: z
          .int()
          .optional()
          .describe(
            "How many of the lines are missing whichever pairing is true: at least one, or left out.",
          ),
        onlyInActualAtLeast: z
          .int()
          .optional()
          .describe(
            "How many of the candidates are no line's whichever pairing is true: at least one, or left out. They aren't in `onlyInActual`.",
          ),
      }),
    )
    .describe(
      "Lines and transactions that could be each other in more than one way, each group once: show it to the person and let them say which is which. Never choose for them.",
    ),
  onlyInActual: z
    .array(rowSchema)
    .describe(
      `The account's transactions from \`start\` to \`end\` that no line can be, newest first, at most ${MAX_LISTED}. An uncleared one near the end may not have reached the bank yet.`,
    ),
  signsLookReversed: z
    .literal(true)
    .optional()
    .describe(
      "Only when more lines would match with the opposite sign: the amounts were probably given the wrong way round. Ask the person, and compare again.",
    ),
  matchedOutsidePeriod: z
    .int()
    .optional()
    .describe(
      "Only when a matched or doubtful transaction has `outsidePeriod`: how many. If the statement is compared in parts, a line of the next or the previous part may be the same transaction: one found in two parts is doubtful, ask the person.",
    ),
  leftOut: leftOutSchema,
});

export type GetStatementComparisonOutput = z.infer<typeof output>;

/** Refuses what the statement can't be, before the budget is opened. */
export function periodOf(
  lines: readonly { date: string }[],
  asked: { start?: string | undefined; end?: string | undefined },
): Period {
  const days = lines.map(({ date }) => date).sort();
  const start = asked.start ?? days[0] ?? "";
  const end = asked.end ?? days.at(-1) ?? "";
  if (start > end) {
    throw new ToolFailure("invalid-request", "`start` is after `end`.");
  }
  if (daysBetween(start, end) + 1 > MAX_DAYS) {
    throw new ToolFailure(
      "invalid-request",
      "Compare at most a year at a time.",
    );
  }
  refuseLines(lines, ({ date }) =>
    date < start || date > end
      ? "outside the days the statement covers."
      : null,
  );
  return { start, end };
}

/** Refuses the lines `why` finds at fault, all of them, grouped by why. */
function refuseLines<T>(
  lines: readonly T[],
  why: (line: T) => string | null,
): void {
  const atFault = lines.flatMap((line, index) => {
    const reason = why(line);
    return reason === null ? [] : [{ index, why: reason }];
  });
  if (atFault.length === 0) return;
  throw new ToolFailure(
    "invalid-request",
    byReason("lines", atFault, MAX_REASON),
  );
}

/** How long a refusal may be: room for every line at fault, by its place. */
const MAX_REASON = 1500;

/** Each line in cents; those of 0, or with decimals the currency hasn't, are refused. */
function linesOf(
  lines: readonly { date: string; amount: string }[],
  format: BudgetFormat,
): StatementLine[] {
  const cents = lines.map(({ amount }) => {
    try {
      return signedCents(amount, format);
    } catch (thrown) {
      if (thrown instanceof ToolFailure) return thrown.message;
      throw thrown;
    }
  });
  refuseLines(cents, (amount) =>
    typeof amount === "string"
      ? amount
      : amount === 0
        ? "the amount is 0, which no bank line has."
        : null,
  );
  return lines.map(({ date }, index) => ({
    date,
    amount: Number(cents[index]),
  }));
}

interface Named {
  readonly accounts: readonly Account[];
  readonly payees: readonly Payee[];
  readonly format: BudgetFormat;
}

/** The answer, from what was read: a plain function. */
export function describeComparison(
  account: Account,
  period: Period,
  lines: readonly StatementLine[],
  rows: readonly Transaction[],
  { accounts, payees, format }: Named,
): GetStatementComparisonOutput {
  const compared = compareLines(lines, rows, period);
  const payeeOf = namer(payees);
  const accountOf = namer(accounts);
  const outside = ({ date }: Transaction) =>
    date < period.start || date > period.end;
  const rowOf = (row: Transaction): z.infer<typeof rowSchema> => {
    const other = accountOf(row.transferAccountId);
    return {
      id: row.id,
      date: row.date,
      amountCents: row.amount,
      payee: other === null ? (payeeOf(row.payeeId)?.name ?? null) : null,
      cleared: row.cleared,
      ...(row.reconciled ? { reconciled: true as const } : {}),
      ...(row.isSplit ? { split: true as const } : {}),
      ...(other === null ? {} : { transferTo: other.name }),
      ...(outside(row) ? { outsidePeriod: true as const } : {}),
    };
  };
  const lineOf = (line: number) => {
    const { date, amount } = lines[line] ?? { date: "", amount: 0 };
    return { line, date, amount: money(amount, format) };
  };
  const doubtfulLines = compared.doubtful.reduce(
    (sum, group) => sum + group.lines.length,
    0,
  );
  const outsideCount = [
    ...compared.matched.map(({ transaction }) => transaction),
    ...compared.doubtful.flatMap(({ candidates }) => candidates),
  ].filter(outside).length;
  const listed = compared.onlyInActual.slice(0, MAX_LISTED);
  return {
    currency: currencyOf(format),
    account: { id: account.id, name: account.name },
    start: period.start,
    end: period.end,
    counts: {
      lines: lines.length,
      matched: compared.matched.length,
      missing: compared.missing.length,
      doubtful: doubtfulLines,
      onlyInActual: compared.onlyInActual.length,
    },
    matched: compared.matched.map(({ line, transaction }) => ({
      ...lineOf(line),
      transaction: rowOf(transaction),
    })),
    missing: compared.missing.map(lineOf),
    doubtful: compared.doubtful.map((group) => ({
      lines: group.lines.map(lineOf),
      candidates: group.candidates.map(rowOf),
      ...(group.missingAtLeast > 0
        ? { missingAtLeast: group.missingAtLeast }
        : {}),
      ...(group.onlyInActualAtLeast > 0
        ? { onlyInActualAtLeast: group.onlyInActualAtLeast }
        : {}),
    })),
    onlyInActual: listed.map(rowOf),
    ...(compared.signsLookReversed ? { signsLookReversed: true as const } : {}),
    ...(outsideCount > 0 ? { matchedOutsidePeriod: outsideCount } : {}),
    leftOut: leftOutOf([
      {
        what: "transactions only in Actual",
        count: compared.onlyInActual.length - listed.length,
        why: `At most ${MAX_LISTED} are listed, the newest; compare a shorter period for the rest.`,
      },
      {
        what: "the account's starting balance",
        count: compared.startingBalanceInPeriod ? 1 : 0,
        why: "No line of a statement stands for it: it is neither matched nor listed.",
      },
    ]),
  };
}

export const getStatementComparison = defineTool({
  name: "get_statement_comparison",
  title: "Compare a bank statement with an account",
  description: `Compares 1 to ${MAX_LINES} lines of a bank statement with one account, and changes nothing. Give each line's day and signed amount only, in the statement's order; keep its description yourself, and find it by the line's place. Each line is matched, missing in Actual, or doubtful, and the account's transactions with no line are listed too. A line matches a transaction with exactly its amount, at most ${MATCH_DAYS} days apart, a split as its whole; with more than one possible pairing it is doubtful: show those to the person, never choose for them. For the balance alone, use get_account_reconciliation.`,
  input,
  output,
  hints: READS_ONLY,
  run: async (asked, { budget }) => {
    const period = periodOf(asked.lines, asked);
    return budget.read(async (open) => {
      const accounts = await open.accounts();
      const account = pick(accounts, asked.account, "account");
      const format = await open.format();
      const lines = linesOf(asked.lines, format);
      const rows = await open.transactions({
        accountId: account.id,
        start: addDays(period.start, -MATCH_DAYS),
        end: addDays(period.end, MATCH_DAYS),
        // A split is one payment at the bank: its whole, never its parts.
        whole: true,
      });
      const payees = await open.payees();
      return describeComparison(account, period, lines, rows, {
        accounts,
        payees,
        format,
      });
    });
  },
});
