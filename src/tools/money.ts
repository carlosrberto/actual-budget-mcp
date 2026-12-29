// An amount as every tool returns it: integer cents, as Actual stores
// it, and the same amount written as Actual's app writes it in the
// budget's currency. The model reads `formatted`; `cents` is exact.

import * as z from "zod";
import { formatAmount } from "../actual/format.js";
import type { BudgetFormat } from "../actual/index.js";
import { ToolFailure } from "./types.js";

export const moneySchema = z.strictObject({
  cents: z
    .int()
    .describe(
      "Integer hundredths of the currency unit, whatever the currency (71500 is ¥715).",
    ),
  formatted: z.string().describe("As Actual's app writes it."),
});

export type Money = z.infer<typeof moneySchema>;

export function money(cents: number, format: BudgetFormat): Money {
  return { cents, formatted: formatAmount(cents, format) };
}

/** The cents of an amount in units, "-12.50", whatever the currency. */
export function exactCents(amount: string): number {
  const negative = amount.startsWith("-");
  const [units = "", decimals = ""] = amount.replace("-", "").split(".");
  const cents = Number(units) * 100 + Number(decimals.padEnd(2, "0"));
  // Not -0, which is another value to some comparisons.
  return negative && cents !== 0 ? -cents : cents;
}

/**
 * The opposite of `exactCents`: for a call to say an amount that the
 * currency's own form may round, as Actual can work out a part of a yen.
 */
export function exactAmount(cents: number): string {
  const digits = String(Math.abs(cents)).padStart(3, "0");
  return `${cents < 0 ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/**
 * The cents of an amount written in units without a sign, "12.50". Refuses
 * decimals of a currency that has none.
 */
export function unsignedCents(amount: string, format: BudgetFormat): number {
  const cents = exactCents(amount);
  if (format.currency.decimalPlaces === 0 && cents % 100 !== 0) {
    throw new ToolFailure(
      "invalid-request",
      "The budget's currency has no decimals.",
    );
  }
  return cents;
}

/**
 * An amount written in units with a sign, "-12.50", for what has no
 * direction: a balance, or what is budgeted. `refusal` says how to write it.
 */
export function signedInput(refusal: string) {
  return z.string().regex(/^-?\d{1,10}(\.\d{1,2})?$/, refusal);
}

/** The cents of an amount as `signedInput` lets it through. */
export function signedCents(amount: string, format: BudgetFormat): number {
  const negative = amount.startsWith("-");
  const cents = unsignedCents(amount.replace("-", ""), format);
  // Not -0, which is another value to some comparisons.
  return negative && cents !== 0 ? -cents : cents;
}

/** The budget's currency, as a tool states it once per answer. */
export const currencySchema = z.strictObject({
  code: z
    .string()
    .nullable()
    .describe("ISO 4217 code, or null when the budget has no currency set."),
  symbol: z.string().nullable(),
  decimalPlaces: z
    .int()
    .describe("Decimals the app shows; amounts are still stored in cents."),
});

export function currencyOf(
  format: BudgetFormat,
): z.infer<typeof currencySchema> {
  const { code, symbol, decimalPlaces } = format.currency;
  return {
    code: code === "" ? null : code,
    symbol: symbol === "" ? null : symbol,
    decimalPlaces: format.hideFraction ? 0 : decimalPlaces,
  };
}
