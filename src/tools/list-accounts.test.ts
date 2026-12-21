// The answer list_accounts builds from what the adapter read: plain
// data in, plain data out, no Actual. The end-to-end tests check the
// same against a real Actual and the seed.

import { describe, expect, it } from "vitest";
import { budgetFormatFromPrefs } from "../actual/format.js";
import type { Account, AccountTotals } from "../actual/index.js";
import { describeAccounts, listAccounts } from "./list-accounts.js";

const usd = budgetFormatFromPrefs({ defaultCurrencyCode: "USD" });

const ACCOUNTS: Account[] = [
  { id: "a1", name: "Tracking", offBudget: true, closed: false, balance: 5000 },
  {
    id: "a2",
    name: "Checking",
    offBudget: false,
    closed: false,
    balance: 12345,
  },
  { id: "a3", name: "Old", offBudget: false, closed: true, balance: 0 },
  { id: "a4", name: "Card", offBudget: false, closed: false, balance: -999 },
];

const TOTALS: AccountTotals = {
  all: 16346,
  onBudget: 11346,
  offBudget: 5000,
  closed: 0,
};

describe("describeAccounts", () => {
  it("lists open accounts, on budget first, and says the closed one was left out", () => {
    const answer = describeAccounts(ACCOUNTS, TOTALS, usd, false);
    expect(answer.accounts.map((a) => a.id)).toEqual(["a2", "a4", "a1"]);
    expect(answer.accounts[1]).toEqual({
      id: "a4",
      name: "Card",
      offBudget: false,
      closed: false,
      balance: { cents: -999, formatted: "-$9.99" },
    });
    expect(answer.totals).toEqual({
      all: { cents: 16346, formatted: "$163.46" },
      onBudget: { cents: 11346, formatted: "$113.46" },
      offBudget: { cents: 5000, formatted: "$50.00" },
    });
    expect(answer.leftOut).toEqual([
      expect.objectContaining({ what: "closed accounts", count: 1 }),
    ]);
    expect(answer.currency).toEqual({
      code: "USD",
      symbol: "$",
      decimalPlaces: 2,
    });
  });

  it("lists closed accounts last, with their total, when asked", () => {
    const answer = describeAccounts(ACCOUNTS, TOTALS, usd, true);
    expect(answer.accounts.map((a) => a.id)).toEqual(["a2", "a4", "a1", "a3"]);
    expect(answer.totals.closed).toEqual({ cents: 0, formatted: "$0.00" });
    expect(answer.leftOut).toEqual([]);
  });

  it("leaves nothing out when there is no closed account", () => {
    const open = ACCOUNTS.filter((a) => !a.closed);
    expect(describeAccounts(open, TOTALS, usd, false).leftOut).toEqual([]);
  });

  it("states a budget with no currency as nulls", () => {
    const answer = describeAccounts(
      [],
      TOTALS,
      budgetFormatFromPrefs({}),
      false,
    );
    expect(answer.currency).toEqual({
      code: null,
      symbol: null,
      decimalPlaces: 2,
    });
    expect(answer.accounts).toEqual([]);
  });
});

describe("list_accounts' output schema", () => {
  it("refuses cents that aren't an integer", () => {
    const answer = describeAccounts(ACCOUNTS, TOTALS, usd, false);
    expect(listAccounts.output.safeParse(answer).success).toBe(true);
    const broken = structuredClone(answer);
    const first = broken.accounts[0];
    if (first === undefined) throw new Error("no account");
    first.balance.cents = 12.5;
    expect(listAccounts.output.safeParse(broken).success).toBe(false);
  });
});
