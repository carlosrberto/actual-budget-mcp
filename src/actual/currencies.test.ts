// The copy in currencies.ts against the installed library's own table,
// read from its bundle: a new Actual release that changes a currency
// fails here, before the server shows a wrong symbol or decimal.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { CURRENCIES, currencyFor } from "./currencies.js";

interface LibraryCurrency {
  code: string;
  symbol: string;
  decimalPlaces: number;
}

/** `var currencies = [...]` in dist/index.js, evaluated as the literal it is. */
function libraryCurrencies(): LibraryCurrency[] {
  const path = createRequire(import.meta.url).resolve("@actual-app/api");
  const text = readFileSync(path, "utf8");
  const start = text.indexOf("//#region ../loot-core/src/shared/currencies.ts");
  const end = text.indexOf("function getCurrency(", start);
  expect(start, "the currencies region in the bundle").toBeGreaterThan(-1);
  expect(end, "getCurrency after it").toBeGreaterThan(start);
  const block = text.slice(start, end);
  const literal = block.slice(block.indexOf("["), block.lastIndexOf("]") + 1);
  // The library's own code, which this process loads anyway.
  return new Function(`return ${literal}`)() as LibraryCurrency[];
}

describe("the currency table", () => {
  it("is the installed library's, in its order", () => {
    expect(
      CURRENCIES.map(([code, symbol, decimalPlaces]) => ({
        code,
        symbol,
        decimalPlaces,
      })),
    ).toEqual(
      libraryCurrencies().map(({ code, symbol, decimalPlaces }) => ({
        code,
        symbol,
        decimalPlaces,
      })),
    );
  });

  it("falls back to None for an empty or unknown code, as getCurrency does", () => {
    expect(currencyFor("")).toEqual({ code: "", symbol: "", decimalPlaces: 2 });
    expect(currencyFor("XYZ")).toEqual({
      code: "",
      symbol: "",
      decimalPlaces: 2,
    });
    expect(currencyFor("JPY")).toEqual({
      code: "JPY",
      symbol: "¥",
      decimalPlaces: 0,
    });
  });
});
