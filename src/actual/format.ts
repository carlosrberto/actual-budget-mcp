// How Actual's app writes an amount, so the tools can say it the same
// way. Plain code on plain data, with no import of Actual's library:
// it runs wherever the tools run, also when phase 4 moves the budget
// to a worker process.
//
// Read in Actual 26.12.0 (tag v26.12.0 of actualbudget/actual):
//
// - packages/desktop-client/src/hooks/useFormat.ts: a `financial`
//   amount takes `defaultCurrencyCode`, `numberFormat`, `hideFraction`,
//   `currencySymbolPosition` and `currencySpaceBetweenAmountAndSymbol`
//   from the synced prefs. The currency is `getCurrency(code || "")`
//   (whatever the `flags.currency` feature flag says: only the
//   spreadsheet's formulas check it). Decimals are 0 with
//   `hideFraction`, else the currency's. With a currency set, the
//   symbol goes before (the default) or after the number, after the
//   minus sign, with U+202F between them if the pref is on. The app
//   wraps a leading symbol in U+202A and U+202C (bidi embedding marks);
//   those are left out here, as they only steer how a UI draws it.
// - packages/loot-core/src/shared/util.ts: `parseNumberFormat` (an
//   unknown format is `comma-dot`), `getNumberFormat` (the locale for
//   each format, fixed decimals, `’` for `apostrophe-dot`, "-0" as
//   "0"), and `integerToCurrency`, which divides by 100 whatever the
//   currency's decimals: every amount is stored as hundredths.

import { currencyFor } from "./currencies.js";
import type { BudgetFormat, NumberFormat } from "./types.js";

const LOCALES: Record<NumberFormat, string> = {
  "comma-dot": "en-US",
  "dot-comma": "de-DE",
  "space-comma": "fr-FR",
  "apostrophe-dot": "de-CH",
  "comma-dot-in": "en-IN",
};

function isNumberFormat(value: unknown): value is NumberFormat {
  return typeof value === "string" && Object.hasOwn(LOCALES, value);
}

/**
 * The budget's format from its synced prefs (`preferences/get`: ids to
 * string values), read as the app's `useFormat` reads them.
 */
export function budgetFormatFromPrefs(
  prefs: Readonly<Record<string, unknown>>,
): BudgetFormat {
  const code =
    typeof prefs.defaultCurrencyCode === "string"
      ? prefs.defaultCurrencyCode
      : "";
  return {
    currency: currencyFor(code),
    numberFormat: isNumberFormat(prefs.numberFormat)
      ? prefs.numberFormat
      : "comma-dot",
    hideFraction: prefs.hideFraction === "true",
    symbolPosition:
      prefs.currencySymbolPosition === "after" ? "after" : "before",
    spaceBetweenAmountAndSymbol:
      prefs.currencySpaceBetweenAmountAndSymbol === "true",
  };
}

/** The largest magnitude Actual does arithmetic on (`safeNumber`). */
const MAX_SAFE_AMOUNT = 2 ** 51 - 1;

/** An amount in integer cents, written as the app writes it. */
export function formatAmount(cents: number, format: BudgetFormat): string {
  if (!Number.isInteger(cents) || Math.abs(cents) > MAX_SAFE_AMOUNT) {
    throw new RangeError("An amount must be an integer Actual can store.");
  }
  const decimals = format.hideFraction ? 0 : format.currency.decimalPlaces;
  let number = new Intl.NumberFormat(LOCALES[format.numberFormat], {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(cents / 100);
  if (format.numberFormat === "apostrophe-dot") {
    number = number.replace(/'/g, "’");
  }
  if (number === "-0") number = "0";

  const { code, symbol } = format.currency;
  if (code === "" || symbol === "") return number;
  const sign = number.startsWith("-") ? "-" : "";
  const digits = sign === "" ? number : number.slice(1);
  const space = format.spaceBetweenAmountAndSymbol ? "\u202F" : "";
  return format.symbolPosition === "after"
    ? `${sign}${digits}${space}${symbol}`
    : `${sign}${symbol}${space}${digits}`;
}
