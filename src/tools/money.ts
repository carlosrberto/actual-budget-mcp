// An amount as every tool returns it: integer cents, as Actual stores
// it, and the same amount written as Actual's app writes it in the
// budget's currency. The model reads `formatted`; `cents` is exact.

import * as z from "zod";
import { formatAmount } from "../actual/format.js";
import type { BudgetFormat } from "../actual/index.js";

export const moneySchema = z.strictObject({
  cents: z
    .int()
    .describe(
      "Integer hundredths of the currency unit, as Actual stores every amount, whatever the currency (for the yen too: 71500 is ¥715).",
    ),
  formatted: z
    .string()
    .describe(
      "The amount as Actual's app writes it, in the budget's currency.",
    ),
});

export type Money = z.infer<typeof moneySchema>;

export function money(cents: number, format: BudgetFormat): Money {
  return { cents, formatted: formatAmount(cents, format) };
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
