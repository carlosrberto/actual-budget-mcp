// Amounts written as Actual's app writes them (see format.ts for what
// was read). The expected strings are written out by hand.

import { describe, expect, it } from "vitest";
import { budgetFormatFromPrefs, formatAmount } from "./format.js";

const NNBSP = "\u202F";

describe("budgetFormatFromPrefs", () => {
  it("defaults as the app does when nothing is set", () => {
    expect(budgetFormatFromPrefs({})).toEqual({
      currency: { code: "", symbol: "", decimalPlaces: 2 },
      numberFormat: "comma-dot",
      hideFraction: false,
      symbolPosition: "before",
      spaceBetweenAmountAndSymbol: false,
    });
  });

  it("reads every pref the app reads", () => {
    expect(
      budgetFormatFromPrefs({
        defaultCurrencyCode: "EUR",
        numberFormat: "dot-comma",
        hideFraction: "true",
        currencySymbolPosition: "after",
        currencySpaceBetweenAmountAndSymbol: "true",
      }),
    ).toEqual({
      currency: { code: "EUR", symbol: "€", decimalPlaces: 2 },
      numberFormat: "dot-comma",
      hideFraction: true,
      symbolPosition: "after",
      spaceBetweenAmountAndSymbol: true,
    });
  });

  it("treats unknown values as the app does", () => {
    expect(
      budgetFormatFromPrefs({
        defaultCurrencyCode: "XYZ",
        numberFormat: "dots",
        hideFraction: "yes",
        currencySymbolPosition: "left",
      }),
    ).toEqual(budgetFormatFromPrefs({}));
  });
});

describe("formatAmount", () => {
  const plain = budgetFormatFromPrefs({});

  it("writes hundredths with no currency set", () => {
    expect(formatAmount(401040, plain)).toBe("4,010.40");
    expect(formatAmount(-4499, plain)).toBe("-44.99");
    expect(formatAmount(0, plain)).toBe("0.00");
    expect(formatAmount(812, plain)).toBe("8.12");
  });

  it("puts the symbol before by default, after the sign", () => {
    const usd = budgetFormatFromPrefs({ defaultCurrencyCode: "USD" });
    expect(formatAmount(123456, usd)).toBe("$1,234.56");
    expect(formatAmount(-4499, usd)).toBe("-$44.99");
  });

  it("puts it after, with a narrow no-break space, when set", () => {
    const eur = budgetFormatFromPrefs({
      defaultCurrencyCode: "EUR",
      numberFormat: "dot-comma",
      currencySymbolPosition: "after",
      currencySpaceBetweenAmountAndSymbol: "true",
    });
    expect(formatAmount(401040, eur)).toBe(`4.010,40${NNBSP}€`);
    expect(formatAmount(-4499, eur)).toBe(`-44,99${NNBSP}€`);
  });

  it("shows no decimals for the yen, still dividing by 100", () => {
    const jpy = budgetFormatFromPrefs({ defaultCurrencyCode: "JPY" });
    expect(formatAmount(71500, jpy)).toBe("¥715");
    expect(formatAmount(300000, jpy)).toBe("¥3,000");
    // Half a yen, as stored hundredths can hold, rounds as Intl does.
    expect(formatAmount(-40, jpy)).toBe("¥0");
  });

  it("hides the fraction when set, and never writes -0", () => {
    const hidden = budgetFormatFromPrefs({ hideFraction: "true" });
    expect(formatAmount(123456, hidden)).toBe("1,235");
    expect(formatAmount(-40, hidden)).toBe("0");
  });

  it("uses each number format's separators", () => {
    const at = (numberFormat: string) =>
      formatAmount(123456789, budgetFormatFromPrefs({ numberFormat }));
    expect(at("comma-dot")).toBe("1,234,567.89");
    expect(at("dot-comma")).toBe("1.234.567,89");
    expect(at("space-comma")).toBe(`1${NNBSP}234${NNBSP}567,89`);
    expect(at("apostrophe-dot")).toBe("1’234’567.89");
    expect(at("comma-dot-in")).toBe("12,34,567.89");
  });

  it("refuses an amount that isn't integer cents", () => {
    expect(() => formatAmount(1.5, plain)).toThrow(RangeError);
    expect(() => formatAmount(2 ** 52, plain)).toThrow(RangeError);
  });
});
