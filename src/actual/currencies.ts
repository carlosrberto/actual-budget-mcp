// Actual's currencies, as its app knows them: the code, the symbol it
// writes and the decimals it shows. Copied from @actual-app/api 26.12.0
// (`currencies` in dist/index.js, from loot-core's
// src/shared/currencies.ts), which doesn't export it. Each currency's
// own `numberFormat` and `symbolFirst` are left out: the app's
// formatting (`useFormat`) reads neither, only the budget's prefs.
//
// currencies.test.ts reads the table from the installed library and
// fails if this copy differs, so an Actual upgrade can't drift it.

/** [code, symbol, decimal places], in Actual's order; `""` is "None". */
export const CURRENCIES: readonly (readonly [string, string, number])[] = [
  ["", "", 2],
  ["AED", "د.إ", 2],
  ["ARS", "Arg$", 2],
  ["AUD", "A$", 2],
  ["BDT", "৳", 2],
  ["BRL", "R$", 2],
  ["BYN", "Br", 2],
  ["CAD", "CA$", 2],
  ["CHF", "CHF", 2],
  ["CLP", "CLP$", 2],
  ["CNY", "¥", 2],
  ["COP", "Col$", 2],
  ["CRC", "₡", 2],
  ["CZK", "Kč", 2],
  ["DKK", "kr", 2],
  ["DOP", "RD$", 2],
  ["EGP", "ج.م", 2],
  ["EUR", "€", 2],
  ["GBP", "£", 2],
  ["GTQ", "Q", 2],
  ["HKD", "HK$", 2],
  ["HUF", "Ft", 2],
  ["IDR", "Rp", 2],
  ["ILS", "₪", 2],
  ["INR", "₹", 2],
  ["IRR", "﷼", 0],
  ["JMD", "J$", 2],
  ["JPY", "¥", 0],
  ["KRW", "₩", 0],
  ["LKR", "Rs.", 2],
  ["MDL", "L", 2],
  ["MKD", "ден", 2],
  ["MXN", "$", 2],
  ["MYR", "RM", 2],
  ["NOK", "kr", 2],
  ["PEN", "S/", 2],
  ["PHP", "₱", 2],
  ["PKR", "Rs.", 2],
  ["PLN", "zł", 2],
  ["QAR", "ر.ق", 2],
  ["RON", "lei", 2],
  ["RSD", "дин", 2],
  ["RUB", "₽", 2],
  ["SAR", "ر.س", 2],
  ["SEK", "kr", 2],
  ["SGD", "S$", 2],
  ["THB", "฿", 2],
  ["TRY", "₺", 2],
  ["TWD", "NT$", 2],
  ["TZS", "TSh", 2],
  ["UAH", "₴", 2],
  ["USD", "$", 2],
  ["UYU", "$U", 2],
  ["UZS", "UZS", 2],
  ["ZAR", "R", 2],
];

export interface Currency {
  readonly code: string;
  readonly symbol: string;
  readonly decimalPlaces: number;
}

/**
 * The currency for a code, as Actual's `getCurrency`: an unknown or
 * empty code is "None" (no symbol, two decimals).
 */
export function currencyFor(code: string): Currency {
  const found = CURRENCIES.find(([known]) => known === code) ?? CURRENCIES[0];
  if (found === undefined) throw new Error("unreachable: no currencies");
  const [known, symbol, decimalPlaces] = found;
  return { code: known, symbol, decimalPlaces };
}
